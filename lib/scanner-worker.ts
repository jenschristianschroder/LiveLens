import { inputSize } from "./detections";
import { Tensor, loadLiteRt, loadAndCompile } from "@litertjs/core";
import { decode } from "./efficientdet";
import type { Detection } from "./detections";

declare const MODEL_BYTES: number;
declare const WASM_BYTES: number;
export type ScannerMessage =
  | { type: "loading"; percent: number }
  | { type: "starting" | "ready" }
  | { type: "error"; message: string }
  | { type: "result"; boxes: Detection[] };

function send(message: ScannerMessage) {
  self.postMessage(message);
}

let received = 0;
let percent = -1;
let lastReport = 0;
async function download(url: string, size: number) {
  const response = await fetch(url, { cache: "force-cache" });
  if (
    !response.ok ||
    !response.body ||
    response.headers.get("content-type")?.includes("text/html")
  ) {
    throw new Error("Scanner asset unavailable");
  }
  const bytes = new Uint8Array(size);
  const reader = response.body.getReader();
  let offset = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes.set(value, offset);
    offset += value.length;
    received += value.length;
    const next = Math.floor((100 * received) / (WASM_BYTES + MODEL_BYTES));
    // Keep the idle deadline fresh on slow links even below 1% progress.
    if (next !== percent || performance.now() - lastReport > 1000) {
      lastReport = performance.now();
      percent = next;
      send({ type: "loading", percent });
    }
  }
  if (offset !== size) throw new Error("Incomplete scanner download");
  return bytes;
}

async function start() {
  let message =
    "Scanner download failed. Check your connection, reload the page and try again.";
  try {
    const [wasm, model] = await Promise.all([
      download("/scanner-runtime/litert-gzip.bin?v=2.6.0", WASM_BYTES),
      download("/efficientdet-lite0-fp16.tflite?v=1", MODEL_BYTES),
    ]);
    send({ type: "starting" });
    message =
      "This browser couldn’t start the scanner. Update your browser and check that WebAssembly is enabled.";
    const stream = new Blob([wasm])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    const compiled = await WebAssembly.compileStreaming(
      new Response(stream, { headers: { "Content-Type": "application/wasm" } }),
    );
    // Give Emscripten the module we already downloaded. LiteRT runs the
    // model directly on CPU without a worker canvas, DOM or WebGL context.
    Object.assign(self, {
      Module: {
        instantiateWasm(
          imports: WebAssembly.Imports,
          ready: (instance: WebAssembly.Instance) => void,
        ) {
          ready(new WebAssembly.Instance(compiled, imports));
        },
      },
    });
    await loadLiteRt("/scanner-runtime/litert.js");
    const detector = await loadAndCompile(model, { accelerator: "wasm" });
    const rgb = new Float32Array(inputSize * inputSize * 3);
    self.onmessage = async ({ data }: MessageEvent<Uint8ClampedArray>) => {
      let input: Tensor | undefined;
      let output: Tensor[] = [];
      try {
        for (let i = 0, j = 0; i < data.length; i += 4) {
          rgb[j++] = (data[i] - 127.5) / 127.5;
          rgb[j++] = (data[i + 1] - 127.5) / 127.5;
          rgb[j++] = (data[i + 2] - 127.5) / 127.5;
        }
        input = new Tensor(rgb, [1, inputSize, inputSize, 3]);
        output = await detector.run(input);
        const scores = output[0].toTypedArray();
        const boxes = output[1].toTypedArray();
        if (!(scores instanceof Float32Array && boxes instanceof Float32Array))
          throw new Error("Unexpected model output");
        send({ type: "result", boxes: decode(scores, boxes) });
      } catch {
        send({
          type: "error",
          message: "Couldn’t analyze the camera frame. Restart the scanner.",
        });
      } finally {
        output.forEach((t) => t.delete());
        input?.delete();
      }
    };
    send({ type: "ready" });
  } catch {
    send({ type: "error", message });
  }
}
void start();
