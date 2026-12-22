import { z } from "zod";

// Standard USD per million tokens. See the model pages and pricing links in README.
const mini = { input: 0.75, cached: 0.075, output: 4.5 };
const astra = { input: 8, cached: 0.4, output: 40 };
const astraLong = { input: 16, cached: 0.8, output: 60 };

const count = z.int().nonnegative();
const usage = z.object({
  input_tokens: count,
  output_tokens: count,
  input_tokens_details: z
    .object({
      cached_tokens: count.nullish(),
      cache_write_tokens: count.nullish(),
      cache_write_tokens_details: z
        .object({
          ttl_30m_tokens: count,
          ttl_12h_tokens: count,
        })
        .nullish(),
    })
    .nullish(),
});

// Report only a monetary estimate to the browser. Output includes reasoning,
// and image tokens already contribute to input_tokens.
export function responseCost(
  model: "mini" | "astra",
  raw: unknown,
): { costUsd?: number } {
  const result = usage.safeParse(raw);
  if (!result.success) return {};
  const {
    input_tokens: input,
    output_tokens: output,
    input_tokens_details: details,
  } = result.data;
  const price = model === "mini" ? mini : input > 272000 ? astraLong : astra;
  const cached = details?.cached_tokens ?? 0;
  const ttl = details?.cache_write_tokens_details;
  const longWrites = ttl?.ttl_12h_tokens ?? 0;
  const shortWrites = ttl?.ttl_30m_tokens ?? details?.cache_write_tokens ?? 0;
  const writes = shortWrites + longWrites;
  if (
    (details?.cache_write_tokens != null &&
      details.cache_write_tokens !== writes) ||
    cached + writes > input
  )
    return {};
  // Mini has no cache write premium. Astra prices writes separately from reads.
  const weightedInput =
    input -
    cached +
    (model === "astra" ? shortWrites * 0.25 + longWrites * 1.5 : 0);
  return {
    costUsd:
      (weightedInput * price.input +
        cached * price.cached +
        output * price.output) /
      1_000_000,
  };
}
