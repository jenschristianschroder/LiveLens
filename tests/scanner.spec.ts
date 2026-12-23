import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function open(page: Page) {
  const traffic: string[] = [];
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/") ||
      (!["localhost", "127.0.0.1"].includes(url.hostname) &&
        url.protocol.startsWith("http"))
    )
      traffic.push(url.pathname);
  });
  if (page.context().browser()?.browserType().name() === "chromium")
    await page.context().grantPermissions(["camera"]);
  await page.goto("/scanner");
  await page.evaluate(() => document.fonts.ready);
  return traffic;
}

test("scanner is protected and reachable from both modes on a small phone", async ({
  page,
  baseURL,
}) => {
  expect((await fetch(new URL("/scanner", baseURL))).status).toBe(401);
  await page.setViewportSize({ width: 320, height: 680 });
  for (const path of ["/", "/compare"]) {
    await page.goto(path);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await page.getByRole("link", { name: "Scanner" }).click();
    await expect(
      page.getByRole("button", { name: "Start scanner" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Exit scanner" }).click();
    await expect(
      page.getByRole("heading", { name: "What should I watch for?" }),
    ).toBeVisible();
  }
});

test("scanner runs the local detector, fills the viewport, and stops on a hidden tab", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const traffic = await open(page);
  await page.screenshot({ path: info.outputPath("phone-idle.png") });
  await expect(page.locator("video")).toBeHidden();
  await page.getByRole("button", { name: "Start scanner" }).click();
  await expect(page.locator(".scan-data")).toContainText(/\d+ ms/, {
    timeout: 20000,
  });
  expect(await page.locator("video").boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 390,
    height: 844,
  });
  expect(
    await page.locator("video").evaluate((v) => getComputedStyle(v).objectFit),
  ).toBe("cover");
  await page.screenshot({ path: info.outputPath("phone-active.png") });
  await page.getByRole("button", { name: "Scanner settings" }).click();
  await page.getByLabel("Scan sweep").uncheck();
  await expect(page.locator(".scan-sweep")).toHaveCount(0);
  await page.getByLabel("Minimum confidence").fill("65");
  await expect(page.getByText("65%", { exact: true }).first()).toBeVisible();
  await page.evaluate(() => {
    const stream = document.querySelector("video")!.srcObject as MediaStream;
    Object.assign(window, { scannerTracks: stream.getTracks() });
    Object.defineProperty(document, "hidden", { value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "tab was hidden",
  );
  await expect(page.locator(".target")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      (
        window as unknown as { scannerTracks: MediaStreamTrack[] }
      ).scannerTracks.map((t) => [t.kind, t.readyState]),
    ),
  ).toEqual([["video", "ended"]]);
  expect(traffic).toEqual([]);
});

test("denied camera access leaves no stream and makes no paid calls", async ({
  page,
}) => {
  const traffic = await open(page);
  await page.evaluate(() => {
    MediaDevices.prototype.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await page.getByRole("button", { name: "Start scanner" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Camera permission denied",
  );
  await expect(page.locator("video")).toBeHidden();
  expect(traffic).toEqual([]);
});

test.describe("iPhone Edge profile", () => {
  // This user agent lacks the Safari Version token. The original detector
  // tried to access document inside its worker on this browser.
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/136.0.3240.93 Mobile/15E148 Safari/605.1.15",
  });
  test("real model places labels over the two cats and two dogs in Google's sample", async ({
    page,
  }, info) => {
    test.slow();
    const fixture = process.env.SCANNER_FIXTURE;
    test.skip(
      !fixture,
      "Supply the MediaPipe cats_and_dogs.jpg fixture to run the image accuracy check.",
    );
    await page.setViewportSize({ width: 960, height: 480 });
    const traffic = await open(page);
    await page.screenshot({ path: info.outputPath("idle.png") });
    await page.evaluate(
      async (data) => {
        const image = new Image();
        image.src = "data:image/jpeg;base64," + data;
        await image.decode();
        MediaDevices.prototype.getUserMedia = async () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext("2d")!;
          const draw = () => ctx.drawImage(image, 0, 0);
          draw();
          setInterval(draw, 80);
          return canvas.captureStream(12);
        };
      },
      (await readFile(fixture!)).toString("base64"),
    );
    await page.getByRole("button", { name: "Start scanner" }).click();
    const targets = page.getByRole("listitem");
    await expect(targets).toHaveCount(4, { timeout: 15000 });
    await expect(targets.filter({ hasText: "dog" })).toHaveCount(2);
    await expect(targets.filter({ hasText: "cat" })).toHaveCount(2);
    expect(await page.evaluate(() => document.fullscreenElement?.tagName)).toBe(
      "MAIN",
    );
    await expect(page.locator(".scan-data")).toContainText("Hz", {
      timeout: 12000,
    });
    console.log(
      "Scanner fixture",
      await page.locator(".scan-data").innerText(),
    );
    await page.screenshot({ path: info.outputPath("animals.png") });
    await page.getByRole("button", { name: "Scanner settings" }).click();
    await page.getByLabel("Minimum confidence").fill("90");
    await expect(targets).toHaveCount(0);
    await page.getByLabel("Minimum confidence").fill("45");
    await page.getByRole("button", { name: "Scanner settings" }).click();
    await expect(targets).toHaveCount(4);
    await page.getByRole("button", { name: "Exit fullscreen" }).click();
    await expect(
      page.getByRole("button", { name: "Enter fullscreen" }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("video")).toHaveCSS("width", "390px");
    await expect(targets.filter({ hasText: "dog" })).toHaveCount(2);
    await expect(targets.filter({ hasText: "cat" })).toHaveCount(0);
    await expect(page.locator(".scan-data")).toContainText("Hz", {
      timeout: 12000,
    });
    await page.screenshot({ path: info.outputPath("portrait.png") });
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(targets).toHaveCount(0);
    expect(
      await page.evaluate(() => document.querySelector("video")!.srcObject),
    ).toBeNull();
    expect(traffic).toEqual([]);
  });
});

test("failed scanner asset load ends capture and permits an explicit retry", async ({
  page,
}) => {
  const traffic = await open(page);
  await page.route("**/scanner-worker.js", (route) => route.abort());
  await page.getByRole("button", { name: "Start scanner" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "detector couldn’t load",
  );
  expect(
    await page.evaluate(() => document.querySelector("video")!.srcObject),
  ).toBeNull();
  await expect(
    page.getByRole("button", { name: "Start scanner" }),
  ).toBeEnabled();
  expect(traffic).toEqual([]);
});

test("stopping before permission resolves immediately releases a late camera", async ({
  page,
}) => {
  const traffic = await open(page);
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const stream = canvas.captureStream(10);
    const pending = Promise.withResolvers<MediaStream>();
    Object.assign(window, {
      release: () => pending.resolve(stream),
      lateTrack: stream.getVideoTracks()[0],
    });
    MediaDevices.prototype.getUserMedia = () => pending.promise;
  });
  await page.getByRole("button", { name: "Start scanner" }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.evaluate(() =>
    (window as unknown as { release: () => void }).release(),
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { lateTrack: MediaStreamTrack }).lateTrack
            .readyState,
      ),
    )
    .toBe("ended");
  expect(traffic).toEqual([]);
});

test("download progress, stalled transfer, and retry without reloading", async ({
  page,
}) => {
  const traffic = await open(page);
  await page.clock.install();
  const blocked = Promise.withResolvers<void>();
  await page.route(
    "**/efficientdet-lite0-fp16.tflite*",
    async (route) => {
      await blocked.promise;
      await route.abort();
    },
    { times: 1 },
  );
  const start = page.getByRole("button", { name: "Start scanner" });
  await start.click();
  try {
    // Only the engine can complete. No idle timeout should fire while its
    // bytes are arriving, then a stalled model request must release capture.
    await expect(page.locator(".scan-progress")).toContainText(
      /Loading [1-9]\d%/,
    );
    await page.clock.fastForward(16000);
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "download stalled",
    );
    expect(
      await page.evaluate(() => document.querySelector("video")!.srcObject),
    ).toBeNull();
  } finally {
    blocked.resolve();
  }
  await start.click();
  await expect(page.locator(".scan-data")).toContainText(/\d+ ms/, {
    timeout: 20000,
  });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(traffic).toEqual([]);
});
