import type { ChargeSink } from "./cost";
import { RequestError, streamAnswer } from "./api";
import { cameraError, openCamera } from "./capture";
import { connectLive } from "./transport";

export type Status =
  "Camera off" | "Connecting" | "Ready" | "Running" | "Finishing";
export type Model = "live" | "mini";
type Answer = {
  text: string;
  firstMs?: number;
  completeMs?: number;
  error?: string;
  correct?: boolean;
};
export type Trial = { question: string; live: Answer; mini: Answer };

export function paired(trial: Trial) {
  return (
    trial.live.completeMs !== undefined && trial.mini.completeMs !== undefined
  );
}

function median(values: number[]) {
  if (!values.length) return;
  values.sort((a, b) => a - b);
  return (
    (values[Math.floor(values.length / 2)] +
      values[Math.floor((values.length - 1) / 2)]) /
    2
  );
}

export function summarize(pairs: Trial[], model: Model) {
  const answers = pairs.map((pair) => pair[model]);
  return {
    firstMs: median(answers.map((a) => a.firstMs!)),
    completeMs: median(answers.map((a) => a.completeMs!)),
    rated: answers.filter((a) => a.correct !== undefined).length,
    correct: answers.filter((a) => a.correct).length,
  };
}

function snapshot(video: HTMLVideoElement) {
  const { videoWidth: w, videoHeight: h } = video;
  if (!w || !h || video.readyState < 2) throw Error();
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 512 / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas
    .getContext("2d", { alpha: false })!
    .drawImage(video, 0, 0, canvas.width, canvas.height);
  const image = canvas.toDataURL("image/jpeg", 0.7);
  canvas.width = canvas.height = 0;
  return image;
}

type UI = {
  charge: ChargeSink;
  status: (value: Status) => void;
  notice: (reason: string) => void;
  update: (trial: Trial, newTrial: boolean) => void;
};

export class Benchmark {
  private session?: AbortController;
  private live?: ReturnType<typeof connectLive>;
  private ready = false;
  private trial?: Trial;
  private started = 0;
  private deadline?: number;
  private quiet?: number;
  private cooldown?: number;
  private timeout?: number;

  constructor(
    private video: HTMLVideoElement,
    private ui: UI,
  ) {}

  async start() {
    if (this.session) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.isSecureContext ||
      !AbortSignal.any ||
      !window.RTCPeerConnection
    ) {
      this.ui.notice(
        "Use a current browser with WebRTC on HTTPS or localhost.",
      );
      return;
    }
    this.session = new AbortController();
    const { signal } = this.session;
    this.ui.notice("");
    this.ui.status("Connecting");
    const stop = (reason?: string) => this.stop(reason);
    try {
      const stream = await openCamera(this.video, signal, stop);
      if (!stream || signal.aborted) return;
      this.timeout = window.setTimeout(
        () => stop("Five-minute limit reached. Start again when ready."),
        300000,
      );
      this.live = connectLive(
        stream.getVideoTracks()[0],
        {
          charge: this.ui.charge,
          ready: () => {
            this.ready = true;
            this.ui.status("Ready");
          },
          delta: (text) => this.liveText(text),
          fail: stop,
          fallback: (reason) =>
            stop(
              reason +
                " Both models are required. Restart the camera to retry.",
            ),
        },
        true,
      );
    } catch (error) {
      if (!signal.aborted) stop(cameraError(error));
    }
  }

  run(question: string) {
    if (!this.ready || !this.session || !this.live || !question.trim()) return;
    this.ready = false;
    this.started = performance.now();
    const trial: Trial = {
      question: question.trim(),
      live: { text: "" },
      mini: { text: "" },
    };
    this.trial = trial;
    this.ui.status("Running");
    this.publish(true);
    this.deadline = window.setTimeout(
      () => this.stop("Live timed out. Restart the camera to retry."),
      15000,
    );
    try {
      this.live.send({
        type: "session.thinking.append",
        delegation_id: null,
        content:
          "The user typed " +
          JSON.stringify(trial.question) +
          ". Answer aloud now.",
      });
    } catch {
      this.stop("Live disconnected. Restart the camera to retry.");
      return;
    }
    if (this.trial === trial) void this.direct(trial, this.session.signal);
  }

  private async direct(trial: Trial, signal: AbortSignal) {
    try {
      const body = JSON.stringify({
        question: trial.question,
        image: snapshot(this.video),
      });
      const costUsd = await streamAnswer(body, signal, (text) => {
        if (this.trial !== trial) return;
        this.append(trial.mini, text);
      });
      if (this.trial !== trial) return;
      if (!trial.mini.text.trim()) throw Error();
      trial.mini.completeMs = performance.now() - this.started;
      this.ui.charge({ source: "mini", usd: costUsd });
    } catch (error) {
      if (this.trial !== trial) return;
      trial.mini.error =
        error instanceof RequestError
          ? error.message
          : "Snapshot failed. Try again.";
    }
    this.publish();
  }

  private append(answer: Answer, text: string) {
    if (!answer.text && !text.trim()) return;
    answer.firstMs ??= performance.now() - this.started;
    answer.text += text;
    this.publish();
  }

  private liveText(text: string) {
    const trial = this.trial;
    if (!trial || trial.live.completeMs !== undefined || !text) return;
    this.append(trial.live, text);
    if (!trial.live.text) return;
    clearTimeout(this.quiet);
    const finish = () => {
      if (this.trial !== trial) return;
      clearTimeout(this.deadline);
      trial.live.completeMs = performance.now() - this.started;
      this.publish();
    };
    // Live sends transcript fragments without a turn-complete event.
    if (/[.!?。！？]["’”)]?$/u.test(trial.live.text.trimEnd())) finish();
    else this.quiet = window.setTimeout(finish, 450);
  }

  private publish(newTrial = false) {
    const t = this.trial!;
    this.ui.update(
      { ...t, live: { ...t.live }, mini: { ...t.mini } },
      newTrial,
    );
    if (
      t.live.completeMs === undefined ||
      (t.mini.completeMs === undefined && !t.mini.error)
    )
      return;
    this.trial = undefined;
    this.ui.status("Finishing");
    // Prevent immediate re-entry while unlabelled transcript tails can arrive.
    this.cooldown = window.setTimeout(() => {
      this.ready = true;
      this.ui.status("Ready");
    }, 600);
  }

  stop(reason = "") {
    this.ready = false;
    clearTimeout(this.timeout);
    clearTimeout(this.cooldown);
    clearTimeout(this.deadline);
    clearTimeout(this.quiet);
    const t = this.trial;
    this.trial = undefined;
    if (t) {
      for (const answer of [t.live, t.mini]) {
        if (answer.completeMs === undefined) answer.error ??= "Interrupted";
      }
      this.ui.update(t, false);
    }
    this.session?.abort();
    this.session = undefined;
    this.live?.close();
    this.live = undefined;
    this.ui.status("Camera off");
    this.ui.notice(reason);
  }
}
