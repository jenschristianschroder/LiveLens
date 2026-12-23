export const inputSize = 320;
export type Rect = { x: number; y: number; w: number; h: number };
export type Detection = Rect & { label: string; score: number };
export type Track = Detection & { id: number; seen: number };

// Match the centered CSS object-fit: cover crop, including after a rotation.
// Normalizing boxes against this crop keeps overlays in viewport coordinates.
export function cameraCrop(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
): Rect {
  const scale = Math.max(viewWidth / width, viewHeight / height);
  const w = viewWidth / scale,
    h = viewHeight / scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

export function overlap(a: Rect, b: Rect) {
  const area =
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return area / (a.w * a.h + b.w * b.h - area);
}

export class Tracker {
  private last: Track[] = [];
  private next = 1;

  clear() {
    this.last = [];
  }

  // Match each prior box at most once. Brief misses are tolerated so labels
  // don't blink every time the score fluctuates near the threshold.
  update(detections: Detection[], now: number) {
    const previous = new Set(this.last);
    const tracks: Track[] = [];
    for (const box of detections) {
      let match: Track | undefined;
      let best = 0.16;
      for (const old of previous) {
        if (old.label !== box.label) continue;
        const iou = overlap(old, box);
        if (iou > best) {
          best = iou;
          match = old;
        }
      }
      const track = { ...box, id: match?.id ?? this.next++, seen: now };
      if (match) {
        previous.delete(match);
        const weight = best > 0.8 ? 0.4 : 0.8;
        for (const key of ["x", "y", "w", "h"] as const)
          track[key] = match[key] + weight * (box[key] - match[key]);
      }
      tracks.push(track);
    }
    for (const old of previous) {
      if (now - old.seen < 210 && !tracks.some((t) => overlap(t, old) > 0.45))
        tracks.push(old);
    }
    this.last = tracks.slice(0, 12);
    return this.last;
  }
}

// Keep labels inside the safe area and use another edge of the box when a
// higher-confidence object already occupies its top edge.
export function labels(tracks: Track[], width: number, height: number) {
  const placed: Rect[] = [];
  const low = Math.min(90, height * 0.2),
    high = height - Math.min(120, height * 0.28) - 26;
  for (const t of tracks) {
    const w = Math.min(width - 20, 84 + Math.min(t.label.length, 18) * 7.5),
      h = 25;
    const left = t.x * width,
      right = (t.x + t.w) * width;
    const top = t.y * height,
      bottom = (t.y + t.h) * height;
    let choice: Rect | undefined,
      best = Infinity;
    for (const y of [
      top - h,
      top + 4,
      bottom - h,
      bottom,
      top + (bottom - top - h) / 2,
    ]) {
      for (const x of [left, right - w, (left + right - w) / 2]) {
        const candidate = {
          x: Math.max(10, Math.min(width - w - 10, x)),
          y: Math.max(low, Math.min(high, y)),
          w,
          h,
        };
        const collisions = placed.reduce(
          (sum, p) => sum + overlap(p, candidate),
          0,
        );
        if (collisions < best) {
          choice = candidate;
          best = collisions;
        }
      }
    }
    placed.push(choice!);
  }
  return placed;
}
