export async function openCamera(
  video: HTMLVideoElement,
  signal: AbortSignal,
  stop: (reason?: string) => void,
  camera: MediaTrackConstraints = { facingMode: { ideal: "environment" } },
) {
  const hidden = () => {
    if (document.hidden) stop("Camera stopped while the tab was hidden.");
  };
  document.addEventListener("visibilitychange", hidden, { signal });
  window.addEventListener("pagehide", () => stop(), { signal });
  window.addEventListener("popstate", () => stop(), { signal });

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { ...camera, width: { ideal: 1280 } },
    audio: false,
  });
  if (signal.aborted) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  signal.addEventListener("abort", () => {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  });
  stream
    .getVideoTracks()[0]
    .addEventListener(
      "ended",
      () => stop("Camera disconnected. Reconnect and start again."),
      { signal },
    );
  video.srcObject = stream;
  await video.play();
  if (signal.aborted) return;
  return stream;
}
export function cameraError(error: unknown) {
  return error instanceof DOMException && error.name === "NotAllowedError"
    ? "Camera permission denied. Allow camera access in site settings and try again."
    : "Camera unavailable. Close other camera apps, check your device and try again.";
}
