import { defineConfig } from "@playwright/test";
export default defineConfig({
  webServer: {
    command: "npm run start -- -p 3100 -H 127.0.0.1",
    url: "http://localhost:3100",
    env: { DEMO_PASSWORD: "test-only", OPENAI_API_KEY: "", DATABASE_URL: "" },
  },
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 1,
  use: {
    baseURL: "http://localhost:3100",
    httpCredentials: { username: "demo", password: "test-only" },
    browserName: process.env.WEBKIT_PATH ? "webkit" : "chromium",
    launchOptions: process.env.WEBKIT_PATH
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
          ],
        },
  },
});
