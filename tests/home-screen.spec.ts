import { test, expect } from "@playwright/test";

test("Home Screen launch waits for camera permission, scans once, and stays stopped", async ({
  page,
  request,
  baseURL,
}) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/scanner?launch=home");
  expect((await fetch(new URL(manifest.start_url, baseURL))).status).toBe(401);
  for (const icon of [...manifest.icons, { src: "/apple-touch-icon.png" }]) {
    const response = await request.get(icon.src);
    expect(response.headers()["content-type"]).toBe("image/png");
  }

  const requests: string[] = [];
  page.context().on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/api/") || path.startsWith("/scanner-runtime/"))
      requests.push(path);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
    const calls: MediaStreamConstraints[] = [];
    Object.assign(window, { calls });
    MediaDevices.prototype.getUserMedia = async (constraints) => {
      calls.push(constraints!);
      await new Promise((resolve) =>
        window.addEventListener("grant-camera", resolve, { once: true }),
      );
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      const interval = setInterval(() => context.fillRect(0, 0, 300, 150), 100);
      const stream = canvas.captureStream(10);
      Object.assign(window, { track: stream.getVideoTracks()[0] });
      window.addEventListener("pagehide", () => clearInterval(interval), {
        once: true,
      });
      return stream;
    };
  });
  await page.goto(manifest.start_url);
  await expect(page.locator(".scan-progress")).toContainText("Starting camera");
  await expect(page).toHaveURL(/\/scanner$/);
  expect(requests).toEqual([]);
  const calls = () =>
    page.evaluate(
      () => (window as unknown as { calls: MediaStreamConstraints[] }).calls,
    );
  expect(await calls()).toEqual([
    {
      audio: false,
      video: expect.objectContaining({ facingMode: { ideal: "environment" } }),
    },
  ]);
  await page.evaluate(() => window.dispatchEvent(new Event("grant-camera")));
  await expect(page.locator(".scan-data")).toContainText(/\d+ ms/, {
    timeout: 20000,
  });
  expect(requests.some((p) => p.startsWith("/api/"))).toBe(false);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Start scanner" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { track: MediaStreamTrack }).track.readyState,
    ),
  ).toBe("ended");
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await page.getByRole("link", { name: "Exit scanner" }).click();
  await page.getByRole("link", { name: "Scanner", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Start scanner" }),
  ).toBeVisible();
  expect(await calls()).toHaveLength(1);
});

test("launch links in normal browser tabs still require Start", async ({
  page,
}) => {
  await page.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await page.goto("/scanner?launch=home");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await expect(
    page.getByRole("button", { name: "Start scanner" }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expect(page).toHaveURL(/launch=home/);
});

test("standalone permission denial allows manual retry without a prompt loop", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      match(query === "(display-mode: standalone)" ? "all" : query);
    let count = 0;
    MediaDevices.prototype.getUserMedia = async () => {
      document.body.dataset.requests = String(++count);
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await page.goto("/scanner?launch=home");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Camera permission denied",
  );
  await expect(page.locator("body")).toHaveAttribute("data-requests", "1");
  await page.getByRole("button", { name: "Start scanner" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-requests", "2");
});
