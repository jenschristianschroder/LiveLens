import test from "node:test";
import assert from "node:assert/strict";
import { paired, summarize } from "../lib/benchmark";
import { streamAnswer } from "../lib/api";
import { comparisonInput } from "../lib/server/validation";
import { directAnswer } from "../lib/server/provider";

test("only complete pairs contribute medians, only graded answers count for accuracy", () => {
  const trial = {
    question: "Color?",
    live: { text: "Blue", firstMs: 220, completeMs: 370 },
    mini: { text: "Red", firstMs: 170, completeMs: 210 },
  };
  const pairs = [
    trial,
    {
      ...trial,
      live: { ...trial.live, firstMs: 100, completeMs: 250, correct: false },
    },
    { ...trial, mini: { text: "", error: "failed" } },
  ].filter(paired);
  assert.equal(pairs.length, 2);
  assert.deepEqual(summarize(pairs, "live"), {
    firstMs: 160,
    completeMs: 310,
    rated: 1,
    correct: 0,
  });
  assert.deepEqual(summarize(pairs, "mini"), {
    firstMs: 170,
    completeMs: 210,
    rated: 0,
    correct: 0,
  });
  assert.equal(summarize([], "mini").firstMs, undefined);
});

test("comparison accepts one bounded JPEG and a non-empty question", () => {
  const image =
    "data:image/jpeg;base64," +
    Buffer.concat([
      Buffer.from([255, 216, 255]),
      Buffer.alloc(100),
      Buffer.from([255, 217]),
    ]).toString("base64");
  assert.ok(comparisonInput.safeParse({ question: "What?", image }).success);
  for (const invalid of [
    { question: " " },
    { question: "x".repeat(501) },
    { image: "hello" },
    { image: image.repeat(5500) },
    { model: "custom" },
  ]) {
    assert.equal(
      comparisonInput.safeParse({ question: "What?", image, ...invalid })
        .success,
      false,
    );
  }
});

const signal = new AbortController().signal;
test("provider stream exposes only answer deltas and the terminal marker", async (t) => {
  const events = [
    { type: "response.created", id: "private" },
    { type: "response.reasoning_text.delta", delta: "private" },
    { type: "response.output_text.delta", delta: "Café" },
    { type: "response.output_text.delta", delta: "." },
    {
      type: "response.completed",
      response: {
        input: "private",
        usage: { input_tokens: 1000, output_tokens: 20 },
      },
    },
  ];
  const data = events
    .map(
      (event) =>
        "event: " +
        event.type +
        "\r\ndata: " +
        JSON.stringify(event) +
        "\r\n\r\n",
    )
    .join("");
  let payload;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      payload = JSON.parse(String(options.body));
      assert.equal(payload.store, false);
      assert.equal(payload.stream, true);
      assert.equal(payload.model, "gpt-5.4-mini");
      assert.equal(payload.reasoning.effort, "none");
      assert.deepEqual(payload.input[0].content, [
        { type: "input_text", text: "What?" },
        { type: "input_image", detail: "low", image_url: "image" },
      ]);
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const byte of new TextEncoder().encode(data))
              controller.enqueue(Uint8Array.of(byte));
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
      );
    },
  );
  const out = await directAnswer("What?", "image", signal);
  assert.match(out.headers.get("cache-control")!, /no-store/);
  assert.equal(
    await out.text(),
    '{"delta":"Café"}\n{"delta":"."}\n{"done":true,"costUsd":0.00084}\n',
  );
});

test("client emits partial text immediately, handles split lines and rejects truncated or failed streams", async (t) => {
  let end = '{"done":true,"costUsd":0.00084}\n';
  let received = "";
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            const encode = (text: string) =>
              controller.enqueue(new TextEncoder().encode(text));
            encode('{"del');
            encode('ta":"Blue"}\n{"delta":"."}\n');
            setTimeout(() => {
              assert.equal(received, "Blue.");
              encode(end);
              controller.close();
            }, 20);
          },
        }),
      ),
  );
  const read = () =>
    streamAnswer("{}", signal, (delta) => {
      received += delta;
    });
  assert.equal(await read(), 0.00084);
  for (end of ["", '{"error":true}\n']) {
    received = "";
    await assert.rejects(read());
  }
});

test("failed, empty and malformed upstream events return a generic stream error", async (t) => {
  let data = "";
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("data: " + data + "\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      }),
  );
  for (data of [
    '{"type":"response.failed","message":"private"}',
    '{"type":"response.completed"}',
    "malformed private",
  ]) {
    const response = await directAnswer("What?", "image", signal);
    assert.equal(await response.text(), '{"error":true}\n');
  }
});
