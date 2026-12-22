import { test } from "node:test";
import assert from "node:assert/strict";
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
