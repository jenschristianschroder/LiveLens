import { post, terminal } from "./api";
import { classify } from "./common";
import { Scene } from "./scene";
import type { CheckTimes } from "./timing";

const IDLE_INTERVAL = 5000;
const CHANGE_INTERVAL = 2500;
const SETTLE_MS = 600;

type Callbacks = {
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
  const controller = new AbortController();
  const { signal } = controller;
  const checks = new CheckCycle();
  let peer: RTCPeerConnection | undefined, channel: RTCDataChannel | undefined;
  let context: AudioContext | undefined, silent: MediaStreamTrack | undefined;
  let video: RTCRtpTransceiver | undefined;
  let checkTimer: number,
    statsTimer: number,
    flushTimer: number,
    settleTimer: number;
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
    flowing = false,
    attached = false;
  const deadline = window.setTimeout(
    () => fallback("Live connection timed out."),
    17000,
  );

  function close() {
    if (signal.aborted) return;
    controller.abort();
    clearTimeout(deadline);
    clearTimeout(checkTimer);
    clearTimeout(flushTimer);
    clearTimeout(statsTimer);
    clearTimeout(settleTimer);
    cb.partial("");
    setAvailable(false);
    scene.clear();
    pending = "";
    void video?.sender.replaceTrack(null).catch(() => {});
    silent?.stop();
    void context?.close().catch(() => {});
    if (channel?.readyState === "open") {
      const timeout = window.setTimeout(() => peer?.close(), 1200);
      channel.onmessage = (event) => {
        try {
          if (JSON.parse(event.data).type === "session.closed") {
            clearTimeout(timeout);
            peer?.close();
          }
        } catch {}
      };
      try {
        channel.send(JSON.stringify({ type: "session.close" }));
        return;
      } catch {}
    }
    peer?.close();
  }

  function fallback(reason: string) {
    if (signal.aborted) return;
    close();
    cb.fallback(reason);
  }

  function schedule(delay: number) {
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(check, delay);
  }

  function check() {
    // When speech spans the deadline, flush() reschedules once it settles.
    if (signal.aborted || pending) return;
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
      channel!.send(JSON.stringify(event));
    } catch {
      fallback("Live disconnected.");
    }
  }

  function flush() {
    const text = pending.trim();
    pending = "";
    cb.partial("");
    if (signal.aborted) return;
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
        if (!signal.aborted && !pending) setAvailable(true);
      }, SETTLE_MS);
    }
    schedule(Math.max(SETTLE_MS, due - now));
  }

  function checkNow() {
    if (available && !pending) check();
  }

  function frame(canvas: HTMLCanvasElement) {
    if (!flowing || signal.aborted) return;
    if (scene.changed(canvas) && available && performance.now() >= nextChangeAt)
      checkNow();
  }

  async function waitForVideo() {
    if (signal.aborted) return;
    try {
      const stats = await video!.sender.getStats();
      if (signal.aborted) return;
      if (
        Array.from(stats.values()).some(
          (s) => s.type === "outbound-rtp" && s.bytesSent > 0,
        )
      ) {
        clearTimeout(deadline);
        flowing = true;
        cb.ready();
        check();
      } else statsTimer = window.setTimeout(waitForVideo, 75);
    } catch {
      fallback("Unable to confirm Live video.");
    }
  }

  async function open() {
    context = new AudioContext();
    const out = context.createMediaStreamDestination();
    const source = context.createConstantSource();
    source.offset.value = 0;
    source.connect(out);
    source.start();
    silent = out.stream.getAudioTracks()[0];
    await context.resume();
    if (signal.aborted) return;
    peer = new RTCPeerConnection();
    // Never attach incoming audio to a playback device.
    peer.addTrack(silent, out.stream);
    video = peer.addTransceiver("video", { direction: "sendonly" });
    const codecs = RTCRtpSender.getCapabilities("video")?.codecs.filter(
      (c) => c.mimeType.toLowerCase() === "video/h264",
    );
    if (!codecs?.length) return fallback("This browser lacks H.264.");
    video.setCodecPreferences(codecs);
    channel = peer.createDataChannel("oai-events");
    peer.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(peer!.connectionState))
        fallback("Live disconnected.");
    };
    channel.onclose = channel.onerror = () => fallback("Live disconnected.");
    channel.onmessage = ({ data }) => {
      if (signal.aborted) return;
      try {
        const event = JSON.parse(data);
        if (event.type === "session.started" && !attached) {
          attached = true;
          if (video?.currentDirection !== "sendonly")
            return fallback("Live did not accept video.");
          void video.sender
            .replaceTrack(camera)
            .then(waitForVideo)
            .catch(() => fallback("Live video unavailable."));
        } else if (
          event.type === "session.output_transcript.delta" &&
          flowing &&
          typeof event.delta === "string"
        ) {
          if (pending && event.start_ms - lastEnd > 1200) flush();
          if (!pending && !event.delta.trim()) return;
          firstAt ??= performance.now();
          setAvailable(false);
          lastEnd = event.end_ms;
          pending += event.delta;
          clearTimeout(flushTimer);
          cb.partial(pending.trim());
          // GPT-Live has no turn-complete event. Keep the longer gap for
          // unfinished phrases, but commit a punctuated answer promptly.
          const complete = /[.!?。！？]["’”)]?$/u.test(pending.trimEnd());
          flushTimer = window.setTimeout(flush, complete ? 220 : 1100);
        } else if (
          ["error", "session.error", "session.closed"].includes(event.type)
        ) {
          if (
            ["insufficient_quota", "invalid_api_key"].includes(
              event.error?.code,
            )
          ) {
            close();
            cb.fail("Check OpenAI credentials and billing before restarting.");
          } else fallback("Live session ended.");
        }
      } catch {
        fallback("Unexpected Live response.");
      }
    };
    await peer.setLocalDescription(await peer.createOffer());
    if (signal.aborted) return;
    const answer = await post<{ sdp: string; id: string }>(
      "live",
      JSON.stringify({ sdp: peer.localDescription!.sdp }),
      signal,
    );
    if (!signal.aborted)
      await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
  }

  void open().catch((e) => {
    if (signal.aborted) return;
    if (terminal(e)) {
      close();
      cb.fail(e.message);
    } else fallback("Live unavailable.");
  });
  return { close, checkNow, frame };
}
