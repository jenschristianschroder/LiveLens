export type Source = "live" | "mini" | "astra";
export type Charge = { source: Source; usd?: number };
export type ChargeSink = (charge: Charge) => void;
export const initialCost = {
  live: 0,
  mini: 0,
  astra: 0,
  missing: { live: 0, mini: 0, astra: 0 },
};
export type Costs = typeof initialCost;

export function addCharge(totals: Costs, { source, usd }: Charge): Costs {
  if (
    typeof usd !== "number" ||
    !Number.isFinite(usd) ||
    (source !== "live" && usd < 0)
  )
    return {
      ...totals,
      missing: { ...totals.missing, [source]: totals.missing[source] + 1 },
    };
  return { ...totals, [source]: Math.max(0, totals[source] + usd) };
}

export function dollars(value: number) {
  if (value === 0) return "$0.00";
  if (value < 0.00001) return "<$0.00001";
  return "$" + value.toFixed(5);
}

// Default WebRTC startup bills 15 voice seconds credited against active time.
// The video surcharge applies only for time actually sharing the camera.
export const liveRates = { voice: 0.05, video: 0.02, initialSeconds: 15 };
export function liveUsd(voiceSeconds: number, videoSeconds: number) {
  return (
    (Math.max(liveRates.initialSeconds, voiceSeconds) * liveRates.voice +
      videoSeconds * liveRates.video) /
    60
  );
}

// Each peer owns a separate meter. Emit differences so a late final receipt
// can reconcile a retired peer without overwriting a new session's charges.
export class LiveMeter {
  private startedAt?: number;
  private videoAt?: number;
  private stoppedAt?: number;
  private reported = 0;
  private billed = 0;
  private final = false;

  constructor(private charge: ChargeSink) {
    this.update();
  }

  start() {
    this.startedAt = performance.now();
  }

  video() {
    this.videoAt = performance.now();
  }

  update(seconds?: unknown, closed = false) {
    if (this.final) return;
    const valid =
      typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0;
    if (valid) this.reported = Math.max(this.reported, seconds);
    const now = this.stoppedAt ?? performance.now();
    const active =
      this.startedAt === undefined ? 0 : (now - this.startedAt) / 1000;
    const video = this.videoAt === undefined ? 0 : (now - this.videoAt) / 1000;
    this.final = closed && valid;
    const voice = this.final ? this.reported : Math.max(this.reported, active);
    const total = liveUsd(voice, video);
    if (total !== this.billed)
      this.charge({ source: "live", usd: total - this.billed });
    this.billed = total;
  }

  stop() {
    this.stoppedAt ??= performance.now();
    this.update();
  }
}
