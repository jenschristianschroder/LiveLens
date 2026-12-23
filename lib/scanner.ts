import { openCamera, cameraError } from "./capture";
import { cameraCrop, inputSize, Tracker, type Track } from "./detections";
import type { ScannerMessage } from "./scanner-worker";

export type ScanState =
  | "Camera off"
  | "Starting camera"
  | `Loading ${number}%`
  | "Starting scanner"
  | "Scanning";
export type Scan = {
  tracks: Track[];
  width: number;
  height: number;
  ms: number;
  hz: number;
};
type UI = {
  state: (state: ScanState) => void;
  readout: (data: Scan | null) => void;
  notice: (message: string) => void;
  elapsed: (ms: number) => void;
  switchable: (enabled: boolean) => void;
};
const engineError =
  "The detector couldn’t load. Reload the page and start the scanner again.";
const downloadStalled =
  "Scanner download stalled. Check your connection and try again.";

// Only one frame can be in flight. The incoming video remains independent
// of inference speed, and the worker is disposed together with the camera.
export class Scanner {
  private session?: AbortController;
  private camera?: AbortController;
  private worker?: Worker;
  private tracker = new Tracker();
  private canvas = document.createElement("canvas");
  private observer?: ResizeObserver;
  private frame = 0;
  private timer = 0;
  private deadline = 0;
  private ready = false;
  private busy = false;
  private devices: MediaDeviceInfo[] = [];
  private current = "";
  private generation = 0;
  private sent = 0;
  private last = 0;
  private hz = 0;
  private pending = 0;
  private videoTime = -1;
  constructor(
    private video: HTMLVideoElement,
    private ui: UI,
  ) {}

  start() {
    if (this.session) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.isSecureContext ||
      !window.Worker
    ) {
      this.ui.notice(
        "Use a current browser with camera access on HTTPS or localhost.",
      );
      return;
    }
    if (!window.WebAssembly?.compileStreaming || !window.DecompressionStream) {
      this.ui.notice(
        "Scanner needs a current browser with WebAssembly and gzip support. Update your browser and try again.",
      );
      return;
    }
    this.ui.notice("");
    this.ui.elapsed(0);
    this.session = new AbortController();
    const { signal } = this.session;
    this.observer = new ResizeObserver(() => this.invalidate());
    this.observer.observe(this.video);
    this.video.addEventListener("resize", () => this.invalidate(), { signal });
    void this.open();
  }

  private invalidate() {
    this.generation++;
    this.last = this.hz = 0;
    this.videoTime = -1;
    this.tracker.clear();
    this.ui.readout(null);
  }

  private async open(device?: string) {
    this.ui.state("Starting camera");
    this.ui.switchable(false);
    this.camera?.abort();
    this.invalidate();
    const controller = new AbortController();
    this.camera = controller;
    const { signal } = controller;
    try {
      const stream = await openCamera(
        this.video,
        signal,
        (reason) => this.stop(reason),
        device ? { deviceId: { exact: device } } : undefined,
      );
      if (!stream || signal.aborted) return;
      this.current = stream.getVideoTracks()[0].getSettings().deviceId ?? "";
      if (!this.worker) {
        const started = performance.now();
        this.timer = window.setInterval(() => {
          const elapsed = performance.now() - started;
          this.ui.elapsed(elapsed);
          if (elapsed >= 300000)
            this.stop("Five-minute limit reached. Start again when ready.");
        }, 500);
        this.ui.state("Loading 0%");
        this.load();
      } else if (this.ready) this.ui.state("Scanning");
      void navigator.mediaDevices
        .enumerateDevices?.()
        .then((devices) => {
          if (signal.aborted) return;
          this.devices = devices.filter(
            (d) => d.kind === "videoinput" && !!d.deviceId,
          );
          this.ui.switchable(this.devices.length > 1);
        })
        .catch(() => {});
    } catch (error) {
      if (!signal.aborted) this.stop(cameraError(error));
    }
  }

  switchCamera() {
    if (!this.session || this.devices.length < 2) return;
    const index = this.devices.findIndex((d) => d.deviceId === this.current);
    const next = this.devices[(index + 1) % this.devices.length];
    this.devices = [];
    void this.open(next.deviceId);
  }

  private load() {
    const { signal } = this.session!;
    try {
      const worker = new Worker("/scanner-runtime/scanner-worker.js");
      this.worker = worker;
      this.deadline = window.setTimeout(
        () => this.stop(downloadStalled),
        15000,
      );
      worker.onerror = worker.onmessageerror = () => {
        if (!signal.aborted) this.stop(engineError);
      };
      worker.onmessage = ({ data }: MessageEvent<ScannerMessage>) => {
        if (signal.aborted) return;
        clearTimeout(this.deadline);
        if (data.type === "loading") {
          this.ui.state(`Loading ${data.percent}%`);
          this.deadline = window.setTimeout(
            () => this.stop(downloadStalled),
            15000,
          );
        } else if (data.type === "starting") {
          this.ui.state("Starting scanner");
          this.deadline = window.setTimeout(
            () =>
              this.stop(
                "Scanner startup stalled. Reload the page and try again.",
              ),
            15000,
          );
        } else if (data.type === "ready") {
          this.ready = true;
          this.ui.state("Scanning");
          this.frame = requestAnimationFrame(this.tick);
        } else if (data.type === "result") {
          this.busy = false;
          if (this.pending !== this.generation) return;
          const now = performance.now();
          if (this.last) {
            const rate = 1000 / (now - this.last);
            this.hz = this.hz ? this.hz * 0.75 + rate * 0.25 : rate;
          }
          this.last = now;
          this.ui.readout({
            tracks: this.tracker.update(data.boxes, now),
            width: this.video.clientWidth,
            height: this.video.clientHeight,
            ms: Math.round(now - this.sent),
            hz: this.hz,
          });
        } else if (data.type === "error") this.stop(data.message);
      };
    } catch {
      this.stop(engineError);
    }
  }

  private tick = (now: number) => {
    if (!this.session) return;
    this.frame = requestAnimationFrame(this.tick);
    const video = this.video;
    if (
      this.busy ||
      now - this.sent < 65 ||
      video.readyState < 2 ||
      video.currentTime === this.videoTime ||
      !video.videoWidth ||
      !video.clientWidth ||
      !video.clientHeight
    )
      return;
    this.videoTime = video.currentTime;
    this.sent = performance.now();
    this.busy = true;
    this.pending = this.generation;
    this.capture();
  };

  private capture() {
    try {
      const video = this.video,
        canvas = this.canvas;
      const source = cameraCrop(
        video.videoWidth,
        video.videoHeight,
        video.clientWidth,
        video.clientHeight,
      );
      // Resize the exact visible crop to the detector's square RGB input.
      // Boxes come back normalized to this crop, including after a rotation.
      if (canvas.width !== inputSize) canvas.width = canvas.height = inputSize;
      const context = canvas.getContext("2d", {
        alpha: false,
        willReadFrequently: true,
      })!;
      context.drawImage(
        video,
        source.x,
        source.y,
        source.w,
        source.h,
        0,
        0,
        inputSize,
        inputSize,
      );
      const pixels = context.getImageData(0, 0, inputSize, inputSize).data;
      this.deadline = window.setTimeout(
        () => this.stop("Scanning stalled. Start the scanner again."),
        10000,
      );
      this.worker!.postMessage(pixels, [pixels.buffer]);
    } catch {
      this.stop(
        "Couldn’t read this camera. Try a different camera or restart.",
      );
    }
  }

  stop(reason = "") {
    if (!this.session) return;
    this.session.abort();
    this.session = undefined;
    this.camera?.abort();
    this.camera = undefined;
    this.worker?.terminate();
    this.worker = undefined;
    this.observer?.disconnect();
    clearInterval(this.timer);
    clearTimeout(this.deadline);
    cancelAnimationFrame(this.frame);
    this.canvas.width = this.canvas.height = 0;
    this.devices = [];
    this.ready = this.busy = false;
    this.invalidate();
    this.ui.switchable(false);
    this.ui.state("Camera off");
    this.ui.notice(reason);
  }
}
