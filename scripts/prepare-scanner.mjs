import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Keep the WASM engine out of the main Next.js bundle. The classic worker
// imports only this pinned, same-origin build after the user starts scanning.
const source = dirname(
  fileURLToPath(import.meta.resolve("@mediapipe/tasks-vision")),
);
const dest = new URL("../public/scanner-runtime/", import.meta.url);
await mkdir(dest, { recursive: true });
for (const file of [
  "vision_bundle.js",
  "wasm/vision_wasm_internal.js",
  "wasm/vision_wasm_internal.wasm",
  "LICENSE",
  "NOTICE",
]) {
  await copyFile(join(source, file), new URL(file.split("/").pop(), dest));
}
