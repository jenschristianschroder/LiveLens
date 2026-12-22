import type { ChargeSink } from "./cost";
import { connectLive } from "./transport";
import { classify } from "./common";
import { Scene } from "./scene";
import type { CheckTimes } from "./timing";

const IDLE_INTERVAL = 5000;
const CHANGE_INTERVAL = 2500;
const SETTLE_MS = 600;

type Callbacks = {
  charge: ChargeSink;
  ready: () => void;
  partial: (text: string) => void;
  available: (ready: boolean) => void;
  report: (text: string, times: CheckTimes) => void;
  fallback: (reason: string) => void;
  fail: (reason: string) => void;
};

export class CheckCycle {
  private unanswered = 0;
  private first = true;
  next(question: string) {
    if (this.unanswered >= 2) return null;
    this.unanswered++;
    return {
      type: "session.thinking.append",
      delegation_id: null,
      content:
        "The user typed " +
        JSON.stringify(question) +
        ". Reply aloud now in one short sentence. " +
        (this.first
          ? "Give the initial answer about the current view."
          : "Report relevant changes only, otherwise say 'No change'."),
    };
  }
  accept(text: string) {
    const kind = classify(text, "");
    if (kind === "empty" || (this.first && kind === "unchanged")) return false;
    this.unanswered = 0;
    this.first = false;
    return true;
  }
}

// The preview owns the camera track. Each focus owns one disposable peer.
export function startLive(
  camera: MediaStreamTrack,
  question: string,
  cb: Callbacks,
) {
  const checks = new CheckCycle();
  let closed = false;
  let checkTimer: number, flushTimer: number, settleTimer: number;
  const scene = new Scene();
  let sentAt: number | undefined, firstAt: number | undefined;
  let nextChangeAt = 0,
    available = false,
    retried = false;
  function setAvailable(value: boolean) {
    available = value;
    cb.available(value);
  }
  let pending = "",
    lastEnd = 0,
    flowing = false;
  const transport = connectLive(camera, {
    charge: cb.charge,
    ready() {
      flowing = true;
      cb.ready();
      check();
    },
    delta(delta, start_ms, end_ms) {
      if (pending && start_ms - lastEnd > 1200) flush();
      if (!pending && !delta.trim()) return;
      firstAt ??= performance.now();
      setAvailable(false);
      lastEnd = end_ms;
      pending += delta;
      clearTimeout(flushTimer);
      cb.partial(pending.trim());
      // GPT-Live has no turn-complete event. Keep the longer gap for
      // unfinished phrases, but commit a punctuated answer promptly.
      const complete = /[.!?。！？]["’”)]?$/u.test(pending.trimEnd());
      flushTimer = window.setTimeout(flush, complete ? 220 : 1100);
    },
    fallback,
    fail(reason) {
      close();
      cb.fail(reason);
    },
  });

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(checkTimer);
    clearTimeout(flushTimer);
    clearTimeout(settleTimer);
    cb.partial("");
    setAvailable(false);
    scene.clear();
    pending = "";
    transport.close();
  }

  function fallback(reason: string) {
    if (closed) return;
    close();
    cb.fallback(reason);
  }

  function schedule(delay: number) {
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(check, delay);
  }

  function check() {
    // When speech spans the deadline, flush() reschedules once it settles.
    if (closed || pending) return;
    const event = checks.next(question);
    if (!event) return fallback("Live missed two checks.");
    try {
      setAvailable(false);
      clearTimeout(settleTimer);
      scene.markCheck();
      retried = sentAt !== undefined;
      sentAt = performance.now();
      nextChangeAt = sentAt + CHANGE_INTERVAL;
      schedule(IDLE_INTERVAL);
      transport.send(event);
    } catch {
      fallback("Live disconnected.");
    }
  }

  function flush() {
    const text = pending.trim();
    pending = "";
    cb.partial("");
    if (closed) return;
    const now = performance.now();
    const accepted = checks.accept(text);
    // Live sends unlabelled deltas, so unmatched and retried replies cannot
    // safely be attributed to an individual request in the speed metrics.
    if (accepted && firstAt !== undefined) {
      cb.report(text, {
        sentAt: retried ? undefined : sentAt,
        firstAt,
        completedAt: now,
      });
    }
    const due = (sentAt ?? now) + IDLE_INTERVAL;
    firstAt = undefined;
    if (accepted) {
      sentAt = undefined;
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (!closed && !pending) setAvailable(true);
      }, SETTLE_MS);
    }
    schedule(Math.max(SETTLE_MS, due - now));
  }

  function checkNow() {
    if (available && !pending) check();
  }

  function frame(canvas: HTMLCanvasElement) {
    if (!flowing || closed) return;
    if (scene.changed(canvas) && available && performance.now() >= nextChangeAt)
      checkNow();
  }

  return { close, checkNow, frame };
}
