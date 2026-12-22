export const APP_NAME = "LiveLens";
export const DEFAULT_FOCUS =
  "Describe what you see and tell me when something changes.";
export const LIMIT = 3_500_000;
export const MAX_FOCUS = 500;
export type Capture = { time: number; image: string };
export type Frame = { offset: number; image: string };
export type Review = {
  answer: string;
  evidence: { offset: number; text: string }[];
  uncertainty: string;
};
export type Failure = {
  error: string;
  code:
    "auth" | "config" | "quota" | "model" | "rate" | "temporary" | "invalid";
};

export function appendFrame(buffer: Capture[], frame: Capture) {
  buffer.push(frame);
  while (buffer.length > 21 || frame.time - buffer[0].time > 10_000)
    buffer.shift();
}

export function encodeFrames(
  frames: Capture[],
  question: string,
  last?: string,
) {
  // JPEG data URLs are ASCII. Avoid serializing the full image set for every
  // possible sample count when a high-detail scene exceeds the byte limit.
  const minimum = Math.min(2, frames.length);
  const bytes = new TextEncoder();
  for (let n = frames.length; n >= minimum && n > 0; n--) {
    const selected = Array.from({ length: n }, (_, i) => {
      const f =
        frames[Math.round((i * (frames.length - 1)) / Math.max(n - 1, 1))];
      return { offset: f.time - frames[0].time, image: f.image };
    });
    const overhead = JSON.stringify({
      question,
      last,
      frames: selected.map((f) => ({ offset: f.offset, image: "" })),
    });
    const size =
      bytes.encode(overhead).length +
      selected.reduce((sum, f) => sum + f.image.length, 0);
    if (size < LIMIT)
      return JSON.stringify({ question, last, frames: selected });
  }
  throw new Error("Cannot encode frames");
}
export function normalize(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
export function classify(text: string, last: string) {
  const clean = normalize(text);
  if (!clean) return "empty";
  return /^(no changes?|nothing (has )?changed)$/.test(clean) ||
    clean === normalize(last)
    ? "unchanged"
    : "report";
}
export const clock = (time: number) =>
  new Date(time).toLocaleTimeString("en-GB", { hour12: false });
export function duration(ms: number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
