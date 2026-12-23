/* global Vision */
// A classic worker lets the MediaPipe loader use importScripts. No frame
// data leaves this worker except normalized boxes, names and scores.
const runtime = "/scanner-runtime";
async function start() {
  importScripts(runtime + "/vision_bundle.js");
  const files = await Vision.FilesetResolver.forVisionTasks(runtime);
  const detector = await Vision.ObjectDetector.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: "/efficientdet-lite0-fp16.tflite",
      delegate: "CPU",
    },
    runningMode: "VIDEO",
    scoreThreshold: 0.3,
    maxResults: 12,
  });
  self.onmessage = ({ data: { frame, time } }) => {
    try {
      const { width, height } = frame;
      const { detections } = detector.detectForVideo(frame, time);
      const boxes = detections.map(
        ({ boundingBox: box, categories: [category] }) => ({
          label: category.categoryName,
          score: category.score,
          x: box.originX / width,
          y: box.originY / height,
          w: box.width / width,
          h: box.height / height,
        }),
      );
      self.postMessage({ type: "result", boxes });
    } catch {
      self.postMessage({ type: "error" });
    } finally {
      frame.close();
    }
  };
  self.postMessage({ type: "ready" });
}
start().catch(() => self.postMessage({ type: "error" }));
