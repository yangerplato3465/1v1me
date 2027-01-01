/** How much the graphics ask of the device. auto: everything, until a match turns out to run slowly. */
export type GraphicsChoice = 'auto' | 'high' | 'low';
export const GRAPHICS: readonly GraphicsChoice[] = ['auto', 'high', 'low'];

/** Pixels drawn per CSS pixel, each way. A phone has 3, which no one sees in a moving picture. */
export const pixelRatio = (low: boolean): number => Math.min(window.devicePixelRatio, low ? 1.25 : 2);

/** The first seconds of a match are slow everywhere: models and shaders are still being readied. */
const GRACE_SECONDS = 8;
const WINDOW_SECONDS = 3;
/** Slower than this, on average, for two windows in a row. */
const SLOW_FPS = 42;
/** A longer frame is a hitch or a hidden page, and says nothing about the graphics. */
const HITCH_SECONDS = 0.25;

/** Tells when a match runs too slowly for the full graphics. */
export class SlowWatch {
  private age = 0;
  private time = 0;
  private frames = 0;
  private slowWindows = 0;

  /** Call it every frame with how long that took; true when it has been slow for a while. */
  update(seconds: number): boolean {
    if (seconds > HITCH_SECONDS) return false;
    this.age += seconds;
    if (this.age < GRACE_SECONDS) return false;
    this.time += seconds;
    this.frames++;
    if (this.time < WINDOW_SECONDS) return false;
    this.slowWindows = this.frames / this.time < SLOW_FPS ? this.slowWindows + 1 : 0;
    this.time = this.frames = 0;
    return this.slowWindows >= 2;
  }
}
