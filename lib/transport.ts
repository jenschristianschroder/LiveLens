import { LiveMeter, type ChargeSink } from "./cost";
import { post, terminal } from "./api";

type Callbacks = {
  charge: ChargeSink;
  ready: () => void;
  delta: (text: string, start: number, end: number) => void;
  fallback: (reason: string) => void;
  fail: (reason: string) => void;
};

// One disposable WebRTC connection. Only the owner can release the camera.
export function connectLive(
  camera: MediaStreamTrack,
  cb: Callbacks,
  compare = false,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let peer: RTCPeerConnection | undefined, channel: RTCDataChannel | undefined;
  let context: AudioContext | undefined, silent: MediaStreamTrack | undefined;
  let video: RTCRtpTransceiver | undefined;
  let meter: LiveMeter | undefined, costTimer: number | undefined;
  let statsTimer: number,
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
    clearTimeout(statsTimer);
    clearInterval(costTimer);
    meter?.stop();
    void video?.sender.replaceTrack(null).catch(() => {});
    silent?.stop();
    void context?.close().catch(() => {});
    if (channel?.readyState === "open") {
      const timeout = window.setTimeout(() => peer?.close(), 1200);
      channel.onmessage = (event) => {
        try {
          const receipt = JSON.parse(event.data);
          if (receipt.type === "session.closed") {
            meter?.update(receipt.usage?.seconds, true);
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
        meter?.video();
        cb.ready();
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
        if (
          event.type === "session.usage.updated" ||
          event.type === "session.closed"
        ) {
          meter?.update(event.usage?.seconds, event.type === "session.closed");
        }
        if (event.type === "session.started" && !attached) {
          meter?.start();
          costTimer = window.setInterval(() => meter?.update(), 1000);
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
          cb.delta(event.delta, event.start_ms, event.end_ms);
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
      JSON.stringify({ sdp: peer.localDescription!.sdp, compare }),
      signal,
    );
    if (signal.aborted) return;
    meter = new LiveMeter(cb.charge);
    await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
  }

  void open().catch((e) => {
    if (signal.aborted) return;
    if (terminal(e)) {
      close();
      cb.fail(e.message);
    } else fallback("Live unavailable.");
  });
  return {
    close,
    send(event: object) {
      if (signal.aborted || channel?.readyState !== "open")
        throw new Error("Live disconnected");
      channel.send(JSON.stringify(event));
    },
  };
}
