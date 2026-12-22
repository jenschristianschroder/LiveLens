import { test, expect, type Page } from "@playwright/test";
import { DEFAULT_FOCUS } from "../lib/common";

async function setup(page: Page) {
  await page.context().grantPermissions(["camera"]);
  await page.addInitScript(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    const audit: {
      requests: MediaStreamConstraints[];
      tracks: MediaStreamTrack[];
    } = { requests: [], tracks: [] };
    Object.assign(window, { audit });
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      audit.requests.push(constraints!);
      const stream = await capture(constraints);
      audit.tracks.push(...stream.getTracks());
      return stream;
    };
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
}
const audit = (page: Page) =>
  page.evaluate(() => {
    const a = (
      window as unknown as {
        audit: {
          requests: MediaStreamConstraints[];
          tracks: MediaStreamTrack[];
        };
      }
    ).audit;
    return {
      audio: a.requests.map((r) => r.audio),
      tracks: a.tracks.map((t) => t.readyState),
    };
  });

for (const mobile of [false, true]) {
  test(
    "desk demo " + (mobile ? "phone viewport" : "desktop"),
    async ({ page }, info) => {
      test.setTimeout(45000);
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1440, height: 940 });
      const reports = [
        "There is a notebook.",
        "A mug was added.",
        "A mug was added!",
        "No change.",
        "The notebook was removed.",
      ];
      let calls = 0,
        reviews = 0,
        live = 0;
      const pending = Promise.withResolvers<void>();
      await page.route("**/api/live", (route) => {
        live++;
        return route.fulfill({
          status: 502,
          json: { code: "model", error: "Live unavailable" },
        });
      });
      await page.route("**/api/observe", async (route) => {
        const { question, frames } = route.request().postDataJSON();
        expect(frames).toHaveLength(2);
        expect(frames[0].image).toContain("data:image/jpeg;base64,");
        calls++;
        await route.fulfill({
          json: {
            costUsd: 0.00042,
            text: question.includes("colour")
              ? "The mug is blue."
              : reports.shift() || "No change",
          },
        });
      });
      await page.route("**/api/deep", async (route) => {
        reviews++;
        const { frames, question } = route.request().postDataJSON();
        if (reviews === 1) expect(question).toContain("object");
        expect(frames.at(-1).offset).toBeLessThanOrEqual(10000);
        expect(Buffer.byteLength(route.request().postData()!)).toBeLessThan(
          3500000,
        );
        if (reviews > 1)
          return route.fulfill({
            status: 502,
            json: { code: "model", error: "Review unavailable" },
          });
        await pending.promise;
        await route.fulfill({
          json: {
            costUsd: 0.012,
            answer: "A mug appeared beside a notebook.",
            evidence: [{ offset: 0, text: "Notebook on the desk." }],
            uncertainty: "Handle partially hidden.",
          },
        });
      });
      await setup(page);
      expect(await audit(page)).toEqual({ audio: [], tracks: [] });
      await page.screenshot({
        fullPage: true,
        path: info.outputPath("initial.png"),
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const textbox = page.getByRole("textbox");
      await page.getByText("Objects", { exact: true }).click();
      await expect(
        page.getByText(DEFAULT_FOCUS, { exact: true }),
      ).toBeVisible();
      await textbox.press("Enter");
      const start = Date.now();
      await page.getByText("Start camera", { exact: true }).click();
      await expect(
        page.getByText("Sampled frames", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("There is a notebook.", { exact: true }),
      ).toBeVisible();
      console.log("First fixture report ms", Date.now() - start);
      const cost = page.getByLabel("Estimated API cost");
      await expect(cost.locator("strong")).toHaveText("$0.00042");
      await expect(page.getByText("Median · 1")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Check now" }),
      ).toBeDisabled();
      expect(live).toBe(1);
      expect(await audit(page)).toEqual({ audio: [false], tracks: ["live"] });
      const review = page.getByRole("button", { name: "Look deeper" });
      await review.dblclick();
      await expect(
        page.getByText("A mug was added.", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("The notebook was removed.", { exact: true }),
      ).toBeVisible({ timeout: 13000 });
      expect(reviews).toBe(1);
      await expect(page.locator(".report")).toHaveCount(3);
      await textbox.fill("What colour is the mug?");
      await page.getByText("Apply focus", { exact: true }).click();
      await expect(
        page.getByText("The mug is blue.", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Median · 1")).toBeVisible();
      expect(live).toBe(2);
      pending.resolve();
      await expect(page.locator(".review")).toContainText("A mug appeared");
      await expect(page.locator(".review")).toContainText("object");
      await expect(cost).toContainText("Reviews $0.01200");
      await expect(cost).toContainText("Live $0.00");
      await expect(cost.locator("strong")).toHaveText(
        "$" + (calls * 0.00042 + 0.012).toFixed(5),
      );
      await page.screenshot({
        fullPage: true,
        path: info.outputPath("active.png"),
      });
      await review.click();
      await expect(
        page.getByText("Review unavailable", { exact: true }),
      ).toBeVisible();
      expect(await audit(page)).toEqual({ audio: [false], tracks: ["live"] });
      await page.getByRole("button", { name: "Stop", exact: true }).click();
      const before = calls;
      expect(await audit(page)).toEqual({ audio: [false], tracks: ["ended"] });
      await page.waitForTimeout(3300);
      expect(calls).toBe(before);
      await expect(page.locator(".report")).toHaveCount(4);
      await page.getByLabel("Clear observations").click();
      await expect(page.locator(".report")).toHaveCount(0);
      await expect(cost.locator("strong")).toHaveText(
        "$" + (before * 0.00042 + 0.012).toFixed(5),
      );
      await textbox.fill(" ");
      await textbox.press("Enter");
      await expect(textbox).toHaveValue(DEFAULT_FOCUS);
    },
  );
}

test("camera denial never reaches a paid endpoint", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/**", (route) => {
    calls++;
    return route.abort();
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await page.goto("/");
  await page.getByText("Start camera", { exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "permission denied",
  );
  expect(calls).toBe(0);
});

test("production without service keys refuses requests", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(
    async () => await (await fetch("/api/live", { method: "POST" })).json(),
  );
  expect(result.code).toBe("config");
  expect(result.error).toContain("OPENAI_API_KEY");
});

test("late replies cannot cross a focus change or a hidden tab", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/live", (route) =>
    route.fulfill({ status: 502, json: { code: "model" } }),
  );
  // Simulate a transport delivering results even after abort.
  await page.evaluate(() => {
    const send = window.fetch;
    const pending: ((text: string) => void)[] = [];
    Object.assign(window, { pending });
    window.fetch = (url, opts) => {
      if (String(url).includes("/api/observe"))
        return new Promise<Response>((resolve) => {
          pending.push((text) => resolve(Response.json({ text })));
        });
      return send(url, opts);
    };
  });
  const reply = (text: string) =>
    page.evaluate(
      (t) =>
        (
          window as unknown as { pending: ((s: string) => void)[] }
        ).pending.shift()!(t),
      text,
    );
  const count = () =>
    page.evaluate(
      () => (window as unknown as { pending: unknown[] }).pending.length,
    );
  await page.getByText("Start camera", { exact: true }).click();
  await expect.poll(count).toBe(1);
  await page.getByRole("textbox").fill("Read the text.");
  await page.getByText("Apply focus", { exact: true }).click();
  await expect.poll(count).toBe(2);
  await reply("Stale observation");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await reply("Stale observation");
  await expect(page.getByText("Camera off", { exact: true })).toBeVisible();
  expect(await audit(page)).toEqual({ audio: [false], tracks: ["ended"] });
  await expect(page.locator(".report")).toHaveCount(0);
});

test("quota failure stops the camera without retries", async ({ page }) => {
  await setup(page);
  let attempts = 0;
  await page.route("**/api/**", (route) => {
    attempts++;
    return route.fulfill({
      status: 429,
      json: { code: "quota", error: "Demo limit reached." },
    });
  });
  await page.getByText("Start camera", { exact: true }).click();
  await expect(page.getByText("Demo limit reached.")).toBeVisible();
  expect((await audit(page)).tracks).toEqual(["ended"]);
  expect(attempts).toBe(1);
});

test("five minute deadline requires explicit restart", async ({ page }) => {
  await setup(page);
  await page.route("**/api/live", (route) =>
    route.fulfill({ status: 502, json: { code: "model" } }),
  );
  await page.route("**/api/observe", (route) =>
    route.fulfill({ json: { text: "One notebook." } }),
  );
  await page.getByText("Start camera", { exact: true }).click();
  await expect(page.getByText("One notebook.")).toBeVisible();
  await page.evaluate(() => {
    const later = Date.now() + 301000;
    Date.now = () => later;
  });
  await expect(page.getByText(/five-minute demo ended/)).toBeVisible();
  expect((await audit(page)).tracks).toEqual(["ended"]);
  await expect(page.getByText("One notebook.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Look deeper" }),
  ).toBeDisabled();
});

test("Live streams one report, checks on time, and ignores internal messages", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/live", (route) =>
    route.fulfill({ json: { sdp: "answer", id: "test-id" } }),
  );
  await page.evaluate(() => {
    // A stationary test scene makes the idle cadence reproducible.
    const desk = document.createElement("canvas");
    desk.width = 640;
    desk.height = 360;
    const ctx = desk.getContext("2d")!;
    ctx.fillRect(0, 0, 640, 360);
    setInterval(() => ctx.fillRect(0, 0, 1, 1), 100);
    navigator.mediaDevices.getUserMedia = async () => desk.captureStream(10);
    const events: string[] = [];
    const timing = { first: 0, last: 0, visible: 0, complete: 0, next: 0 };
    Object.assign(window, { events, timing, desk });
    new MutationObserver(() => {
      if (
        !timing.visible &&
        document.querySelector(".feed")?.textContent?.includes("A ceramic")
      )
        timing.visible = performance.now();
      if (
        !timing.complete &&
        document
          .querySelector(".report")
          ?.textContent?.includes("A ceramic mug.")
      )
        timing.complete = performance.now();
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const channel = {
      readyState: "open",
      onmessage: (_: MessageEvent) => {
        void _;
      },
      send: (json: string) => {
        const event = JSON.parse(json);
        events.push(event.type);
        if (event.type === "session.close") emit({ type: "session.closed" });
        if (event.type !== "session.thinking.append") return;
        if (timing.first) {
          timing.next = performance.now();
          emit({
            type: "session.output_transcript.delta",
            delta: "No change.",
            start_ms: 5200,
            end_ms: 5800,
          });
          return;
        }
        emit({ type: "session.thinking.appended", delta: "internal" });
        timing.first = performance.now();
        emit({
          type: "session.output_transcript.delta",
          delta: "A ceramic",
          start_ms: 0,
          end_ms: 500,
        });
        setTimeout(() => {
          timing.last = performance.now();
          emit({
            type: "session.output_transcript.delta",
            delta: " mug.",
            start_ms: 500,
            end_ms: 1000,
          });
        }, 400);
      },
    };
    function emit(message: object) {
      channel.onmessage(
        new MessageEvent("message", { data: JSON.stringify(message) }),
      );
    }
    class Peer {
      localDescription = { sdp: "offer" };
      addTrack(track: MediaStreamTrack) {
        events.push(track.kind);
      }
      addTransceiver() {
        return {
          currentDirection: "sendonly",
          setCodecPreferences: () => {},
          sender: {
            async replaceTrack(track: MediaStreamTrack | null) {
              events.push(track?.kind || "detached");
            },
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
        events.push("started");
        emit({ type: "session.started" });
      }
      close() {
        events.push("closed");
      }
    }
    Object.assign(window, { RTCPeerConnection: Peer });
  });
  await page.getByText("Start camera", { exact: true }).click();
  await expect(page.getByText("A ceramic mug.", { exact: true })).toBeVisible();
  await page.waitForFunction(
    () => (window as unknown as { timing: { next: number } }).timing.next > 0,
    null,
    { timeout: 8500 },
  );
  const times = await page.evaluate(
    () => (window as unknown as { timing: Record<string, number> }).timing,
  );
  const latency = {
    firstVisible: Math.round(times.visible - times.first),
    finalized: Math.round(times.complete - times.last),
    idleCheck: Math.round(times.next - times.first),
  };
  console.log("Live fixture timings (ms)", latency);
  expect(latency.firstVisible).toBeLessThan(400);
  expect(latency.finalized).toBeLessThan(750);
  expect(latency.idleCheck).toBeGreaterThanOrEqual(4900);
  expect(latency.idleCheck).toBeLessThan(5600);
  await expect(page.getByText("Median · 2")).toBeVisible();
  await expect(page.locator(".report")).toHaveCount(1);
  await expect(page.getByText("No change.", { exact: true })).toHaveCount(0);
  await page.screenshot({
    fullPage: true,
    path: test.info().outputPath("speed.png"),
  });
  // A changed scene can bring the next automatic check forward.
  await page.evaluate(() => {
    const desk = (window as unknown as { desk: HTMLCanvasElement }).desk;
    const ctx = desk.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(100, 50, 200, 200);
  });
  await expect(page.getByText("Median · 3")).toBeVisible({ timeout: 4000 });
  const check = page.getByRole("button", { name: "Check now" });
  await expect(check).toBeEnabled();
  await check.dblclick();
  await expect(page.getByText("Median · 4")).toBeVisible();
  await expect(page.locator(".report")).toHaveCount(1);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { events: string[] }).events,
    ),
  ).toEqual([
    "audio",
    "started",
    "video",
    "session.thinking.append",
    "session.thinking.append",
    "session.thinking.append",
    "session.thinking.append",
    "detached",
    "session.close",
    "closed",
  ]);
});
