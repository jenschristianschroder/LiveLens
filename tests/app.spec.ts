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
      expect(live).toBe(2);
      pending.resolve();
      await expect(page.locator(".review")).toContainText("A mug appeared");
      await expect(page.locator(".review")).toContainText("object");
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

test("Live waits for session start, groups speech, ignores internal messages and closes", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/live", (route) =>
    route.fulfill({ json: { sdp: "answer", id: "test-id" } }),
  );
  await page.evaluate(() => {
    const events: string[] = [];
    Object.assign(window, { events });
    const channel = {
      readyState: "open",
      onmessage: (_: MessageEvent) => {
        void _;
      },
      send: (json: string) => {
        const event = JSON.parse(json);
        events.push(event.type);
        if (event.type === "session.close") emit({ type: "session.closed" });
        if (event.type === "session.thinking.append") {
          emit({ type: "session.thinking.appended", delta: "internal" });
          emit({
            type: "session.output_transcript.delta",
            delta: "A ceramic",
            start_ms: 0,
            end_ms: 500,
          });
          emit({
            type: "session.output_transcript.delta",
            delta: " mug.",
            start_ms: 500,
            end_ms: 1000,
          });
        }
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
    "detached",
    "session.close",
    "closed",
  ]);
});
