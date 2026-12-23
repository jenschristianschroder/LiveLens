import { test } from "node:test";
import assert from "node:assert/strict";
import { decode } from "../lib/efficientdet";
import { cameraCrop, Tracker, labels } from "../lib/detections";

test("scanner follows the centered cover crop through portrait and landscape", () => {
  assert.deepEqual(cameraCrop(1280, 720, 360, 720), {
    x: 460,
    y: 0,
    w: 360,
    h: 720,
  });
  assert.deepEqual(cameraCrop(720, 1280, 1440, 720), {
    x: 0,
    y: 460,
    w: 720,
    h: 360,
  });
  assert.deepEqual(cameraCrop(1280, 720, 640, 360), {
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
  });
});

const mug = { label: "cup", x: 0.15, y: 0.3, w: 0.18, h: 0.4, score: 0.8 };
test("nearby objects keep unique tracks when confidence order changes and expire on misses", () => {
  const tracker = new Tracker();
  const [left, right] = tracker.update([mug, { ...mug, x: 0.55 }], 0);
  const moved = tracker.update(
    [
      { ...mug, x: 0.57 },
      { ...mug, x: 0.13 },
    ],
    100,
  );
  assert.deepEqual(
    moved.map((t) => t.id),
    [right.id, left.id],
  );
  assert.ok(moved[0].x > 0.55 && moved[0].x < 0.57);
  assert.equal(tracker.update([], 200).length, 2);
  assert.equal(tracker.update([], 400).length, 0);
  tracker.update([mug], 500);
  tracker.clear();
  assert.equal(tracker.update([], 501).length, 0);
});

test("scanner labels avoid each other and stay inside a narrow viewport", () => {
  const tracks = new Tracker().update(
    [mug, { ...mug, x: 0.16 }, { ...mug, x: 0.95, y: 0.02 }],
    0,
  );
  const tags = labels(tracks, 320, 568);
  assert.notEqual(tags[0].y, tags[1].y);
  for (const tag of tags) {
    assert.ok(tag.x >= 0 && tag.x + tag.w <= 320);
    assert.ok(tag.y >= 0 && tag.y + tag.h <= 568);
  }
});

test("EfficientDet decodes normalized boxes, suppresses duplicates and drops low scores and unused classes", () => {
  const scores = new Float32Array(19206 * 90);
  const boxes = new Float32Array(19206 * 4);
  // At grid size 10, cell (6, 5), anchor 0 has width and height 0.3.
  const index = 18000 + (5 * 10 + 6) * 9;
  scores[index * 90 + 16] = 0.5;
  scores[index * 90 + 17] = 0.75;
  scores[(index + 3) * 90 + 17] = 0.6;
  scores[11] = 0.95;
  scores[90] = 0.29;
  const detections = decode(scores, boxes);
  assert.equal(detections.length, 1);
  const [dog] = detections;
  assert.equal(dog.label, "dog");
  assert.equal(dog.score, 0.75);
  assert.ok(Math.abs(dog.x - 0.5) < 1e-6 && Math.abs(dog.y - 0.4) < 1e-6);
  assert.equal(dog.w, 0.3);
  assert.equal(dog.h, 0.3);
});

test("EfficientDet uses y then x offsets and log-scaled height then width", () => {
  const scores = new Float32Array(19206 * 90);
  const boxes = new Float32Array(19206 * 4);
  const index = 18900 + (2 * 5 + 2) * 9;
  boxes.set([0.25, -0.25, Math.log(0.5), Math.log(0.25)], index * 4);
  scores[index * 90 + 89] = 0.9;
  const [item] = decode(scores, boxes);
  assert.equal(item.label, "toothbrush");
  assert.ok(Math.abs(item.x - 0.275) < 1e-6 && Math.abs(item.y - 0.5) < 1e-6);
  assert.ok(Math.abs(item.w - 0.15) < 1e-6 && Math.abs(item.h - 0.3) < 1e-6);
});
