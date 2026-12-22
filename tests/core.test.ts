import test from "node:test";
import assert from "node:assert/strict";
import {
  appendFrame,
  classify,
  encodeFrames,
  LIMIT,
  type Capture,
} from "../lib/common";
import { CheckCycle } from "../lib/live";
import { readBody, visionInput, liveInput } from "../lib/server/validation";
import { connect, analyze, ApiError } from "../lib/server/provider";
import { access, sessionId, token, cookieName } from "../lib/server/access";
import { NextRequest } from "next/server";

test("the ring evicts by both age and count", () => {
  const frames: Capture[] = [];
  for (let i = 0; i < 32; i++)
    appendFrame(frames, { time: 500 * i, image: "" });
  assert.equal(frames[0].time, 5500);
  assert.equal(frames.length, 21);
  appendFrame(frames, { time: 26000, image: "" });
  assert.equal(frames.length, 1);
  for (let i = 1; i < 40; i++)
    appendFrame(frames, { time: 26000 + i, image: "" });
  assert.equal(frames.length, 21);
});

test("sampling counts UTF-8 bytes and preserves the endpoints", () => {
  const frames = Array.from({ length: 21 }, (_, i) => ({
    time: i * 500,
    image: String(i) + "x".repeat(300000),
  }));
  const body = encodeFrames(frames, "☕".repeat(500));
  assert.ok(Buffer.byteLength(body) < LIMIT);
  const sampled = JSON.parse(body).frames;
  assert.ok(sampled.length > 2 && sampled.length < 21);
  assert.equal(sampled[0].offset, 0);
  assert.equal(sampled.at(-1).offset, 10000);
  assert.throws(() =>
    encodeFrames([{ time: 0, image: "a".repeat(LIMIT) }], "q"),
  );
});

test("only meaningful changes become reports", () => {
  assert.equal(classify(" No change! ", "mug"), "unchanged");
  assert.equal(classify("A mug.", "A MUG"), "unchanged");
  assert.equal(classify("!", ""), "empty");
  assert.equal(classify("A red mug.", "A blue mug."), "report");
});

test("silent Live falls back after two unanswered checks and resets after speech", () => {
  const checks = new CheckCycle();
  const first = checks.next('read "it"');
  assert.equal(first?.delegation_id, null);
  assert.ok(first?.content.includes(JSON.stringify('read "it"')));
  assert.equal(checks.accept("No change"), false);
  assert.ok(checks.next("q"));
  assert.equal(checks.next("q"), null);
  assert.ok(checks.accept("A mug."));
  assert.ok(checks.next("q"));
  assert.ok(checks.accept("No change."));
  assert.ok(checks.next("q"));
});

test("server caps streamed bodies even without Content-Length", async () => {
  const request = new Request("https://example.test/api/deep", {
    method: "POST",
    body: "x".repeat(LIMIT),
    headers: { "Content-Type": "application/json" },
  });
  await assert.rejects(readBody(request));
});

test("validation rejects unsafe frame metadata, content, counts and SDP", () => {
  const valid = {
    offset: 0,
    image:
      "data:image/jpeg;base64," +
      Buffer.from([255, 216, 255, ...Array(100).fill(1), 255, 217]).toString(
        "base64",
      ),
  };
  const parse = (frames: unknown[]) =>
    visionInput(true).safeParse({ question: "q", frames }).success;
  assert.ok(parse([valid]));
  assert.ok(!parse([]));
  assert.ok(!parse([valid, valid]));
  assert.ok(!parse([valid, { ...valid, offset: 10001 }]));
  assert.ok(!parse([{ ...valid, image: "data:image/png;base64,abc" }]));
  assert.ok(!parse([{ ...valid, image: "data:image/jpeg;base64,aaaa" }]));
  assert.ok(
    !parse(Array.from({ length: 22 }, (_, i) => ({ ...valid, offset: i }))),
  );
  assert.ok(
    !visionInput(false).safeParse({ question: "q", frames: [valid] }).success,
  );
  assert.ok(!liveInput.safeParse({ sdp: "v=0" }).success);
});

test("preview authentication and signed session reject missing or altered credentials", () => {
  const saved = process.env.DEMO_PASSWORD;
  process.env.DEMO_PASSWORD = "test-only";
  try {
    const req = new NextRequest("https://demo.example/");
    assert.equal(access(req), "denied");
    req.headers.set(
      "authorization",
      "Basic " + Buffer.from("demo:test-only").toString("base64"),
    );
    assert.equal(access(req), "allowed");
    const id = token();
    req.cookies.set(cookieName, id);
    assert.equal(sessionId(req), id.slice(0, 36));
    req.cookies.set(cookieName, id + "1");
    assert.equal(sessionId(req), undefined);
  } finally {
    if (saved === undefined) delete process.env.DEMO_PASSWORD;
    else process.env.DEMO_PASSWORD = saved;
  }
});

test("provider contracts keep storage off and separate spoken, sampled and deep work", async (t) => {
  const signal = new AbortController().signal;
  const input = {
    question: "what?",
    frames: [
      { offset: 0, image: "a" },
      { offset: 500, image: "b" },
    ],
  };
  const review = {
    answer: "A cup.",
    evidence: [{ offset: 500, text: "Handle." }],
    uncertainty: "",
  };
  const requests: Record<string, unknown>[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const data = JSON.parse(String(init.body));
      requests.push(data);
      if (data.transport)
        return Response.json({
          session: { id: "abc" },
          transport: { sdp: "answer" },
        });
      return Response.json({
        output: [
          { type: "reasoning" },
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: data.reasoning ? JSON.stringify(review) : "One cup.",
              },
            ],
          },
        ],
      });
    },
  );
  assert.deepEqual(await connect("offer", signal), {
    sdp: "answer",
    id: "abc",
  });
  assert.deepEqual(await analyze(input, false, signal), { text: "One cup." });
  assert.deepEqual(await analyze(input, true, signal), review);
  assert.ok(JSON.stringify(requests[0]).includes('"store":false'));
  assert.equal(requests[1].store, false);
  assert.equal(requests[1].model, "gpt-5.4-mini");
  assert.equal(requests[2].model, "gpt-6.3-astra");
  assert.equal(requests[2].store, false);
  assert.deepEqual(requests[2].reasoning, { effort: "high" });
});

test("provider errors never echo raw upstream contents", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { code: "insufficient_quota", message: "private content" } },
      { status: 429 },
    ),
  );
  await assert.rejects(
    connect("offer", new AbortController().signal),
    (e) =>
      e instanceof ApiError &&
      e.code === "quota" &&
      !e.message.includes("private"),
  );
});
