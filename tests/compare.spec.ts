import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page) {
  await page.context().grantPermissions(["camera"]);
  await page.addInitScript(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = (options) => {
      if (options?.audio !== false)
        throw Error("unexpected microphone request");
      return capture(options);
    };
    const prompts: string[] = [];
    const channel = {
      readyState: "open",
      onmessage: (_: MessageEvent) => {
        void _;
      },
      send: (json: string) => {
        const event = JSON.parse(json);
        if (event.type === "session.close")
          emit({ type: "session.closed", usage: { seconds: 60 } });
        if (event.type !== "session.thinking.append") return;
        prompts.push(event.content);
        emit({ type: "session.thinking.appended", delta: "internal" });
        emit({ type: "session.output_transcript.delta", delta: "  " });
        setTimeout(
          () => emit({ type: "session.output_transcript.delta", delta: "Red" }),
          70,
        );
        setTimeout(
          () =>
            emit({
              type: "session.output_transcript.delta",
              delta: prompts.length === 1 ? " mug." : " mug",
            }),
          320,
        );
      },
    };
    function emit(message: object) {
      channel.onmessage(
        new MessageEvent("message", { data: JSON.stringify(message) }),
      );
    }
    class Peer {
      localDescription = { sdp: "offer" };
      addTrack() {}
      addTransceiver() {
        return {
          currentDirection: "sendonly",
          setCodecPreferences: () => {},
          sender: {
            async replaceTrack() {},
            async getStats() {
              return new Map([[0, { type: "outbound-rtp", bytesSent: 800 }]]);
            },
          },
        };
      }
      createDataChannel() {
        return channel;
      }
      async createOffer() {
        return {};
      }
      async setLocalDescription() {}
      async setRemoteDescription() {
        emit({ type: "session.started" });
        emit({ type: "session.usage.updated", usage: { seconds: 30 } });
        emit({ type: "session.usage.updated", usage: { seconds: 30 } });
      }
      close() {}
    }
    Object.assign(window, { RTCPeerConnection: Peer, prompts });
  });
  const snapshots: string[] = [];
  await page.route("**/api/live", (route) => {
    expect(route.request().postDataJSON().compare).toBe(true);
    return route.fulfill({ json: { sdp: "answer", id: "demo" } });
  });
  await page.route("**/api/compare", (route) => {
    const { question, image } = route.request().postDataJSON();
    expect(image).toMatch(/^data:image\/jpeg;base64,\/9j\//);
    snapshots.push(question);
    return route.fulfill({
      contentType: "application/x-ndjson",
      body: '{"delta":"Blue mug."}\n{"done":true,"costUsd":0.00021}\n',
    });
  });
  await page.goto("/compare");
  await page.evaluate(() => document.fonts.ready);
  return snapshots;
}
const run = (page: Page) =>
  page.getByRole("button", { name: "Run comparison" });
const prompts = (page: Page) =>
  page.evaluate(() => (window as unknown as { prompts: string[] }).prompts);

test("paired questions, prompt isolation, immediate completion, grading and reset", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1400, height: 940 });
  const snapshots = await setup(page);
  await page.screenshot({
    path: info.outputPath("initial.png"),
    fullPage: true,
  });
  await page.getByText("Start camera").click();
  await expect(run(page)).toBeEnabled();
  expect(await prompts(page)).toEqual([]);
  expect(snapshots).toEqual([]);
  const cost = page.getByLabel("Estimated API cost");
  await expect(cost).toContainText("Live $0.025");
  await expect(cost).toContainText("Snapshots $0.00");
  await run(page).dblclick();
  const live = page.getByRole("article", { name: "GPT-Live 1.2" });
  await expect(live.getByText("Red", { exact: true })).toBeVisible();
  await expect(live.getByText("Red mug.")).toBeVisible();
  await expect(page.getByText("Blue mug.")).toBeVisible();
  await expect(page.getByText(/1 paired trial/)).toBeVisible();
  expect(snapshots).toEqual(["What am I holding?"]);
  await expect(cost).toContainText("Snapshots $0.00021");
  const questions = await prompts(page);
  expect(questions).toHaveLength(1);
  expect(questions[0]).toContain(JSON.stringify(snapshots[0]));
  const times = await live.locator("dd").allTextContents();
  expect(parseInt(times[0])).toBeGreaterThanOrEqual(60);
  expect(parseInt(times[1])).toBeLessThan(530);
  await live.getByText("Correct").click();
  await page
    .getByRole("article", { name: "GPT-5.4 mini" })
    .getByText("Wrong")
    .click();
  await expect(page.getByText("1 / 1")).toBeVisible();
  await expect(page.getByText("0 / 1")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("results.png"),
    fullPage: true,
  });
  await run(page).click();
  await expect(page.getByText(/2 paired trials/)).toBeVisible();
  expect(
    parseInt(await live.locator("dd").last().innerText()),
  ).toBeGreaterThanOrEqual(750);
  await page.getByText("Color", { exact: true }).click();
  await run(page).click();
  await expect(page.getByText(/1 paired trial · What color/)).toBeVisible();
  await expect(page.getByText("1 / 1")).toHaveCount(0);
  await page.getByText("Stop", { exact: true }).click();
  await expect(run(page)).toBeDisabled();
  await page.getByText("Clear all").click();
  await expect(page.getByText(/0 paired trials/)).toBeVisible();
  await expect(page.getByText("Blue mug.")).toHaveCount(0);
  await expect(cost).toContainText("Snapshots $0.00063");
  await expect(cost).toContainText("Live $0.05");
  const frozen = await cost.locator("strong").innerText();
  await cost.locator("summary").click();
  await expect(cost.getByText(/15 seconds of voice charges/)).toBeVisible();
  await page.waitForTimeout(1100);
  await expect(cost.locator("strong")).toHaveText(frozen);
});

test("mobile results handle quota failure and ignore late replies after stop", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.route("**/api/compare", (route) =>
    route.fulfill({
      status: 429,
      json: { code: "quota", error: "Limit reached." },
    }),
  );
  await page.getByText("Start camera").click();
  await run(page).click();
  await expect(page.getByText("Limit reached.")).toBeVisible();
  await expect(page.getByText(/Incomplete trial/)).toBeVisible();
  await expect(page.getByText(/0 paired trials/)).toBeVisible();
  await page.screenshot({
    path: info.outputPath("mobile.png"),
    fullPage: true,
  });
  await page.getByTitle("Show cost breakdown").click();
  await expect(page.getByText(/15 seconds of voice charges/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.route("**/api/compare", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: '{"delta":"Late answer"}\n{"done":true,"costUsd":0.00021}\n',
    });
  });
  await run(page).click();
  await page.getByText("Stop", { exact: true }).click();
  await page.waitForTimeout(600);
  await expect(page.getByText("Interrupted", { exact: true })).toHaveCount(2);
  await expect(page.getByText("Late answer")).toHaveCount(0);
  await expect(page.getByLabel("Estimated API cost")).toContainText(
    "Snapshots $0.00",
  );
  await expect(page.getByText(/0 paired trials/)).toBeVisible();
  expect(
    await page.evaluate(() => document.querySelector("video")!.srcObject),
  ).toBeNull();
});

test("watch and speed test link to one another and comparison rejects unauthenticated access", async ({
  page,
  baseURL,
}) => {
  // Native fetch avoids Playwright's configured demo credentials.
  expect((await fetch(new URL("/compare", baseURL))).status).toBe(401);
  expect(
    (await fetch(new URL("/api/compare", baseURL), { method: "POST" })).status,
  ).toBe(403);
  await page.goto("/");
  await page.getByRole("link", { name: "Speed test" }).click();
  await expect(page.getByRole("heading", { name: "Speed test" })).toBeVisible();
  await page.getByRole("link", { name: "Watch mode" }).click();
  await expect(
    page.getByRole("heading", { name: "What should I watch for?" }),
  ).toBeVisible();
});
