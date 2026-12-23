import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

// Use the single-threaded compatibility build. Serve the large WASM binary
// precompressed so first-run size doesn't depend on a CDN compression limit.
const source = join(
  dirname(fileURLToPath(import.meta.resolve("@litertjs/core"))),
  "../wasm",
);
const dest = new URL("../public/scanner-runtime/", import.meta.url);
await mkdir(dest, { recursive: true });
const runtime = "litert_wasm_compat_internal";
const wasm = gzipSync(await readFile(join(source, runtime + ".wasm")), {
  level: 9,
});
await writeFile(new URL("litert-gzip.bin", dest), wasm);
await copyFile(join(source, runtime + ".js"), new URL("litert.js", dest));
const model = await stat(
  new URL("../public/efficientdet-lite0-fp16.tflite", import.meta.url),
);

// Bundle the classic worker separately. Neither the engine nor the model is
// requested until the user starts the camera in Scanner.
await build({
  entryPoints: ["lib/scanner-worker.ts"],
  bundle: true,
  format: "iife",
  target: "es2022",
  outfile: fileURLToPath(new URL("scanner-worker.js", dest)),
  define: {
    WASM_BYTES: String(wasm.length),
    MODEL_BYTES: String(model.size),
  },
});
