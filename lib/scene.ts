// A small, local comparison schedules checks. Only the model creates reports.
export function sceneChanged(
  previous: Uint8ClampedArray,
  current: Uint8ClampedArray,
) {
  let changed = 0;
  for (let i = 0; i < current.length; i += 4) {
    const difference =
      Math.abs(previous[i] - current[i]) +
      Math.abs(previous[i + 1] - current[i + 1]) +
      Math.abs(previous[i + 2] - current[i + 2]);
    if (difference > 96) changed++;
  }
  return changed > (current.length / 4) * 0.03;
}

export class Scene {
  private baseline?: Uint8ClampedArray;
  private latest?: Uint8ClampedArray;
  private ctx?: CanvasRenderingContext2D | null;

  markCheck() {
    this.baseline = this.latest;
  }

  clear() {
    this.baseline = this.latest = undefined;
    if (this.ctx) this.ctx.canvas.width = 0;
    this.ctx = null;
  }

  changed(frame: HTMLCanvasElement) {
    if (this.ctx === undefined) {
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 18;
      this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!this.ctx) return false;
    this.ctx.drawImage(frame, 0, 0, 32, 18);
    const pixels = this.ctx.getImageData(0, 0, 32, 18).data;
    this.latest = pixels;
    if (!this.baseline) {
      this.baseline = pixels;
      return false;
    }
    return sceneChanged(this.baseline, pixels);
  }
}
