export type CheckTimes = {
  sentAt?: number;
  firstAt: number;
  completedAt: number;
};
export type Latency = { firstMs: number; completeMs: number };

export type Measurements = {
  startupMs?: number;
  latest?: Latency;
  medianMs?: number;
  count: number;
};

// Keep durations only. A new focus or a switch to sampling starts a new series.
export class MeasurementsLog {
  private startupMs?: number;
  private completed: number[] = [];

  constructor(private readonly cameraReady: number) {}

  reset(): Measurements {
    this.completed = [];
    return { startupMs: this.startupMs, count: 0 };
  }

  add({ sentAt, firstAt, completedAt }: CheckTimes): Measurements {
    this.startupMs ??= firstAt - this.cameraReady;
    const latency =
      sentAt === undefined
        ? undefined
        : { firstMs: firstAt - sentAt, completeMs: completedAt - sentAt };
    if (latency) this.completed.push(latency.completeMs);
    const sorted = [...this.completed].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return {
      startupMs: this.startupMs,
      latest: latency,
      count: sorted.length,
      medianMs:
        sorted.length === 0
          ? undefined
          : (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2,
    };
  }
}

export function formatMs(ms?: number) {
  if (ms === undefined) return "—";
  return ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(2) + " s";
}
