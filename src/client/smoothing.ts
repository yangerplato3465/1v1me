import { clamp } from '../sim/math';

/** Ticks behind the newest snapshot: 2 is ~66 ms. */
const MIN_DELAY = 2;
const MAX_DELAY = 6;
/** Snapshots remembered: 6 s of them, so one bad moment is forgotten soon. */
const WINDOW = 180;
/** The share of snapshots that must arrive in time; waiting for the very last ones would cost more than it smooths. */
const IN_TIME = 0.98;

/**
 * How far behind the newest snapshot to draw everything but your own champion. Drawing in the
 * past leaves time for late snapshots, or the enemy would freeze and then jump; but the further
 * back, the older what you see. So it is as short as the connection allows, measured by how
 * much later than the quickest ones snapshots have been arriving.
 */
export class Smoothing {
  /** In ticks. */
  delay = MIN_DELAY;
  private readonly offsets: number[] = [];

  /** A snapshot of server tick `tick` arrived; `now` is the local time in ticks, from any start. */
  onSnapshot(tick: number, now: number): void {
    this.offsets.push(now - tick);
    if (this.offsets.length > WINDOW) this.offsets.shift();
    const sorted = [...this.offsets].sort((a, b) => a - b);
    const late = sorted[Math.floor((sorted.length - 1) * IN_TIME)] - sorted[0];
    // One tick more: there has to be a next snapshot to move toward.
    this.delay = clamp(1 + late, MIN_DELAY, MAX_DELAY);
  }
}
