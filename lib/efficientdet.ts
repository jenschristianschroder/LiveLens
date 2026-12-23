import { overlap, type Detection } from "./detections";

// COCO class order from labels.txt inside efficientdet-lite0-fp16.tflite.
// Unassigned class IDs must keep their places in the 90 scores per box.
const classes =
  `person|bicycle|car|motorcycle|airplane|bus|train|truck|boat|traffic light
fire hydrant|???|stop sign|parking meter|bench|bird|cat|dog|horse|sheep
cow|elephant|bear|zebra|giraffe|???|backpack|umbrella|???|???
handbag|tie|suitcase|frisbee|skis|snowboard|sports ball|kite|baseball bat|baseball glove
skateboard|surfboard|tennis racket|bottle|???|wine glass|cup|fork|knife|spoon
bowl|banana|apple|sandwich|orange|broccoli|carrot|hot dog|pizza|donut
cake|chair|couch|potted plant|bed|???|dining table|???|???|toilet
???|tv|laptop|mouse|remote|keyboard|cell phone|microwave|oven|toaster
sink|refrigerator|???|book|clock|vase|scissors|teddy bear|hair drier|toothbrush`.split(
    /[|\n]/,
  );

// Reproduce the pinned model's fixed anchors in tensor order. Each grid cell
// has three scales and three aspect ratios, for a total of 19,206 anchors.
function makeAnchors() {
  const anchors = [];
  for (const grid of [40, 20, 10, 5, 3]) {
    for (let row = 0; row < grid; row++) {
      for (let col = 0; col < grid; col++) {
        for (let scale = 0; scale < 3; scale++) {
          const side = (3 / grid) * 2 ** (scale / 3);
          for (const ratio of [1, Math.SQRT2, Math.SQRT1_2]) {
            anchors.push({
              x: (col + 0.5) / grid,
              y: (row + 0.5) / grid,
              w: side * ratio,
              h: side / ratio,
            });
          }
        }
      }
    }
  }
  return anchors;
}

const anchors = makeAnchors();

export function decode(scores: Float32Array, boxes: Float32Array) {
  if (
    scores.length !== anchors.length * classes.length ||
    boxes.length !== anchors.length * 4
  ) {
    throw new Error("Unexpected EfficientDet output dimensions");
  }
  const candidates: Detection[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const start = i * classes.length;
    let score = 0.3,
      best = -1;
    for (let j = start; j < start + classes.length; j++) {
      if (scores[j] >= score) {
        best = j - start;
        score = scores[j];
      }
    }
    if (best === -1 || classes[best] === "???") continue;
    const label = classes[best];

    // Model outputs are center offsets and log sizes in y, x, h, w order.
    const anchor = anchors[i],
      offset = 4 * i;
    const h = Math.exp(boxes[offset + 2]) * anchor.h;
    const w = Math.exp(boxes[offset + 3]) * anchor.w;
    const y = anchor.y + boxes[offset] * anchor.h - h / 2;
    const x = anchor.x + boxes[offset + 1] * anchor.w - w / 2;
    candidates.push({ label, score, x, y, w, h });
  }

  // Suppress duplicate predictions for the same object.
  const detections: Detection[] = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (detections.some((box) => overlap(box, candidate) > 0.4)) continue;
    detections.push(candidate);
    if (detections.length === 12) break;
  }
  return detections;
}
