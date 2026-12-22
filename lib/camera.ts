import { RequestError, post, terminal } from "./api";
import {
  appendFrame,
  classify,
  normalize,
  encodeFrames,
  type Capture,
  type Review,
} from "./common";
import { startLive } from "./live";
import {
  type CheckTimes,
  MeasurementsLog,
  type Latency,
  type Measurements,
} from "./timing";

export type Status =
  "Camera off" | "Starting" | "Connecting" | "Live" | "Sampled frames";
export type Report = {
  question: string;
  time: number;
  text: string;
  group: number;
  latency?: Latency;
};
export type Detail = {
  question: string;
  start: number;
  end: number;
  result?: Review;
  error?: string;
};
type UI = {
  status: (value: Status) => void;
  notice: (value: string) => void;
  elapsed: (ms: number) => void;
  checked: (time: number) => void;
  buffered: (ready: boolean) => void;
  report: (value: Report) => void;
  partial: (value: string) => void;
  available: (value: boolean) => void;
  timings: (value: Measurements) => void;
  detail: (value: Detail | null) => void;
};

export class Camera {
  private session?: AbortController;
  private stream?: MediaStream;
  private frames: Capture[] = [];
  private stopAnalysis?: () => void;
  private live?: ReturnType<typeof startLive>;
  private timings?: MeasurementsLog;
  private reviewing = false;
  private question = "";
  private group = 0;

  constructor(
    private video: HTMLVideoElement,
    private ui: UI,
  ) {}

  async start(question: string) {
    if (this.session) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.isSecureContext ||
      !AbortSignal.any
    ) {
      this.ui.notice(
        "Use a current browser on HTTPS or localhost with camera access.",
      );
      return;
    }
    this.session = new AbortController();
    const { signal } = this.session;
    this.question = question;
    this.ui.notice("");
    this.ui.status("Starting");
    this.ui.timings({ count: 0 });
    this.ui.elapsed(0);
    this.ui.checked(0);
    const hidden = () => {
      if (document.hidden)
        this.stop("Camera stopped while the tab was hidden.");
    };
    document.addEventListener("visibilitychange", hidden, { signal });
    window.addEventListener("pagehide", () => this.stop(), { signal });
    window.addEventListener("popstate", () => this.stop(), { signal });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      if (signal.aborted) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      stream
        .getVideoTracks()[0]
        .addEventListener(
          "ended",
          () => this.stop("Camera disconnected. Reconnect and start again."),
          { signal },
        );
      this.video.srcObject = stream;
      await this.video.play();
      if (signal.aborted) return;
      this.timings = new MeasurementsLog(performance.now());
      const start = Date.now();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw Error();
      const snap = () => {
        if (signal.aborted) return;
        const now = Date.now();
        this.ui.elapsed(now - start);
        if (now - start >= 300000) {
          this.stop("The five-minute demo ended. Start again when ready.");
          return;
        }
        this.frames = this.frames.filter((f) => now - f.time <= 10000);
        this.ui.buffered(!!this.frames.length);
        const { videoWidth: w, videoHeight: h, readyState } = this.video;
        if (!w || !h || readyState < 2) return;
        const scale = Math.min(1, 960 / Math.max(w, h));
        const width = Math.round(w * scale),
          height = Math.round(h * scale);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        ctx.drawImage(this.video, 0, 0, canvas.width, canvas.height);
        this.live?.frame(canvas);
        appendFrame(this.frames, {
          time: now,
          image: canvas.toDataURL("image/jpeg", 0.7),
        });
        this.ui.buffered(true);
      };
      const timer = window.setInterval(snap, 500);
      signal.addEventListener("abort", () => {
        clearInterval(timer);
        canvas.width = canvas.height = 0;
      });
      snap();
      this.analyze();
    } catch (error) {
      if (!signal.aborted)
        this.stop(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Camera permission denied. Allow camera access in site settings and try again."
            : "Camera unavailable. Close other camera apps, check your device and try again.",
        );
    }
  }

  focus(question: string) {
    if (this.question === question) return;
    this.question = question;
    if (this.stopAnalysis) this.analyze();
  }

  checkNow() {
    this.live?.checkNow();
  }

  private analyze() {
    this.stopAnalysis?.();
    const question = this.question,
      group = ++this.group;
    const controller = new AbortController();
    const { signal } = controller;
    let last = "",
      timer: number,
      failures = 0;
    const timings = this.timings!;
    this.ui.timings(timings.reset());
    this.ui.status("Connecting");
    this.ui.notice("");
    this.ui.checked(0);
    const partial = (text: string) => {
      if (signal.aborted) return;
      const clean = normalize(text);
      // Avoid flashing fragments of a duplicate or a no-change reply.
      const hidden =
        !clean ||
        [
          normalize(last),
          "no changes",
          "nothing changed",
          "nothing has changed",
        ].some((t) => t.startsWith(clean));
      this.ui.partial(hidden ? "" : text);
    };
    const report = (text: string, times: CheckTimes) => {
      if (signal.aborted) return;
      const kind = classify(text, last);
      if (kind === "empty") return;
      const time = Date.now();
      this.ui.checked(time);
      const measurements = timings.add(times);
      this.ui.timings(measurements);
      if (kind === "report") {
        last = text.slice(0, 1500);
        this.ui.report({
          time,
          question,
          text: last,
          group,
          latency: measurements.latest,
        });
      }
    };
    const sample = async () => {
      if (signal.aborted) return;
      const frames = this.frames.slice(-2);
      if (frames.length < 2) {
        timer = window.setTimeout(sample, 500);
        return;
      }
      const start = Date.now();
      let delay = 3000;
      try {
        const sent = performance.now();
        const body = encodeFrames(frames, question, last);
        const result = await post<{ text: string }>("observe", body, signal);
        if (signal.aborted) return;
        failures = 0;
        this.ui.notice("");
        if (Date.now() - frames[1].time < 10000) {
          const received = performance.now();
          report(result.text, {
            sentAt: sent,
            firstAt: received,
            completedAt: received,
          });
        }
      } catch (e) {
        if (signal.aborted) return;
        const message =
          e instanceof RequestError
            ? e.message
            : "Cannot send camera images. Please restart.";
        if (
          terminal(e) ||
          (e instanceof RequestError && e.code === "model") ||
          ++failures >= 4
        ) {
          this.stop(message);
          return;
        }
        delay = 3000 * 2 ** failures;
        this.ui.notice(message + " Retrying shortly.");
      }
      timer = window.setTimeout(
        sample,
        Math.max(0, delay - (Date.now() - start)),
      );
    };
    this.live = startLive(this.stream!.getVideoTracks()[0], question, {
      report,
      partial,
      available: this.ui.available,
      ready: () => this.ui.status("Live"),
      fail: (m) => this.stop(m),
      fallback: (reason) => {
        if (signal.aborted) return;
        this.live = undefined;
        this.ui.timings(timings.reset());
        this.ui.status("Sampled frames");
        this.ui.notice(reason + " Checking recent frames instead.");
        void sample();
      },
    });
    this.stopAnalysis = () => {
      controller.abort();
      clearTimeout(timer);
      this.live?.close();
      this.live = undefined;
    };
  }

  async review() {
    if (!this.session || this.reviewing || !this.frames.length) return;
    const { signal } = this.session;
    const frames = this.frames.slice(),
      question = this.question;
    const info = {
      question,
      start: frames[0].time,
      end: frames[frames.length - 1].time,
    };
    this.reviewing = true;
    this.ui.detail(info);
    try {
      const body = encodeFrames(frames, question);
      frames.length = 0;
      const result = await post<Review>("deep", body, signal);
      if (!signal.aborted) this.ui.detail({ ...info, result });
    } catch (e) {
      if (!signal.aborted)
        this.ui.detail({
          ...info,
          error:
            e instanceof RequestError
              ? e.message
              : "Images too large. Try again with a shorter window.",
        });
    } finally {
      if (!signal.aborted) this.reviewing = false;
    }
  }

  stop(reason = "") {
    if (!this.session) return;
    this.session.abort();
    this.session = undefined;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    this.video.srcObject = null;
    this.stopAnalysis?.();
    this.stopAnalysis = undefined;
    this.frames.length = 0;
    if (this.reviewing) this.ui.detail(null);
    this.reviewing = false;
    this.ui.buffered(false);
    this.ui.status("Camera off");
    this.ui.notice(reason);
  }
}
