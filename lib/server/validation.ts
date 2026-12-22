import { z } from "zod";
import { LIMIT, MAX_FOCUS } from "../common";

export const liveInput = z.strictObject({
  compare: z.boolean().optional(),
  sdp: z
    .string()
    .startsWith("v=0")
    .max(60_000)
    .includes("m=video")
    .includes("H264/")
    .includes("m=audio")
    .includes("m=application"),
});
const frame = z.strictObject({
  offset: z.number().int().min(0).max(10_000),
  image: z
    .string()
    .max(800_000)
    .regex(/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/)
    .refine((s) => {
      const bytes = Buffer.from(s.slice(23), "base64");
      return (
        bytes.length >= 100 && bytes.subarray(-2).toString("hex") === "ffd9"
      );
    }),
});
export const comparisonInput = z.strictObject({
  question: z.string().trim().min(1).max(MAX_FOCUS),
  image: frame.shape.image,
});

export function visionInput(deep: boolean) {
  return z.strictObject({
    question: z.string().trim().min(1).max(MAX_FOCUS),
    last: deep ? z.never().optional() : z.string().max(1500).optional(),
    frames: z
      .array(frame)
      .min(deep ? 1 : 2)
      .max(deep ? 21 : 2)
      .refine((fs) =>
        fs.every((f, i) =>
          i === 0 ? f.offset === 0 : f.offset > fs[i - 1].offset,
        ),
      ),
  });
}
export const review = z.strictObject({
  answer: z.string().trim().min(1).max(2000),
  evidence: z
    .array(
      z.strictObject({
        offset: z.number().int().min(0).max(10000),
        text: z.string().min(1).max(600),
      }),
    )
    .min(1)
    .max(10),
  uncertainty: z.string().max(1000),
});

export async function readBody(req: Request, max = LIMIT) {
  if (
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") || "") ||
    Number(req.headers.get("content-length")) >= max
  )
    throw Error();
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size >= max) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
}
