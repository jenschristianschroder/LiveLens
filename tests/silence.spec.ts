import { test, expect } from "@playwright/test";

test("Chromium generates silent audio and a send-only H.264 offer without a microphone", async ({
  page,
}) => {
  await page.route("http://localhost:3100/proof", (route) =>
    route.fulfill({ contentType: "text/html", body: "<button>Start</button>" }),
  );
  await page.context().grantPermissions(["camera"]);
  await page.goto("/proof");
  await page.locator("button").click();
  const result = await page.evaluate(async () => {
    const media = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false,
    });
    const context = new AudioContext();
    const out = context.createMediaStreamDestination();
    const zero = context.createConstantSource();
    zero.offset.value = 0;
    zero.connect(out);
    zero.start();
    await context.resume();
    const a = new RTCPeerConnection();
    const audio = out.stream.getAudioTracks()[0];
    a.addTrack(audio);
    const v = a.addTransceiver("video", { direction: "sendonly" });
    v.setCodecPreferences(
      RTCRtpSender.getCapabilities("video")!.codecs.filter(
        (c) => c.mimeType === "video/H264",
      ),
    );
    a.createDataChannel("oai-events");
    await a.setLocalDescription(await a.createOffer());
    const offer = a.localDescription!.sdp;
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(out.stream).connect(analyser);
    const recorder = new MediaRecorder(out.stream);
    const bytes = new Promise<number>(
      (resolve) => (recorder.ondataavailable = (e) => resolve(e.data.size)),
    );
    recorder.start();
    await new Promise((resolve) => setTimeout(resolve, 750));
    const data = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    recorder.stop();
    const result = {
      mic: media.getAudioTracks().length,
      audio: audio.readyState,
      peak: Math.max(...data.map(Math.abs)),
      bytes: await bytes,
      video: /m=video[^]*a=sendonly/.test(offer) && offer.includes("H264/"),
      sound: offer.includes("m=audio"),
      channel: offer.includes("m=application"),
    };
    a.close();
    audio.stop();
    media.getTracks().forEach((t) => t.stop());
    await context.close();
    return result;
  });
  console.log(result);
  expect(result).toMatchObject({
    mic: 0,
    peak: 0,
    audio: "live",
    video: true,
    sound: true,
    channel: true,
  });
  expect(result.bytes).toBeGreaterThan(0);
});
