import { dist, normalize, scale, sub, type Vec } from '../../sim/math';

/** Share of the windup spent drawing back before he steps in. */
const STEP_FROM = 0.15;
/** Seconds the blow stays in the target. */
const HOLD = 0.07;
/** A windup gone past this share landed; before it, it was cancelled. */
const LANDED = 0.75;
/** Nobody steps further than this, in world units. */
const MAX_STEP = 150;

export interface LungeInput {
  /** How far through the windup, 0 to 1, or null when not winding up. */
  windup: number | null;
  /** In the middle of a flurry: stay on the target until it is over. */
  flurry: boolean;
  /** Whom it is aimed at, while known. */
  target: Vec | null;
  /** How far from the target's center its body starts. */
  body: number;
  /** How far the weapon gets in front of the attacker. */
  reach: number;
  /** On the move: get back under the feet sooner. */
  moving: boolean;
  /** Dashing, casting, stunned, dead: no stepping in. */
  busy: boolean;
}

/**
 * The step a melee attacker takes into its blow. LoL measures attack range from edge to edge,
 * so at full range the two stand further apart than any arm or sword is long. The figure steps
 * across what is missing, there exactly when the hit lands, and back again. Drawing only: the
 * unit itself never moves.
 */
export class Lunge {
  private amount = 0;
  private from = 0;
  private full = 0;
  private dir: Vec = { x: 1, y: 0 };
  private lastWindup: number | null = null;
  private held = 0;

  step(at: Vec, s: LungeInput, dt: number): Vec {
    if (s.windup !== null && !s.busy && s.target) {
      if (this.lastWindup === null || s.windup < this.lastWindup) this.from = this.amount;
      this.aim(at, s.target, s);
      const k = Math.min(1, Math.max(0, (s.windup - STEP_FROM) / (1 - STEP_FROM)));
      this.amount = this.from + (this.full - this.from) * Math.pow(k, 1.7);
      this.lastWindup = s.windup;
      return scale(this.dir, this.amount);
    }
    if (this.lastWindup !== null) {
      this.held = !s.busy && this.lastWindup >= LANDED ? HOLD : 0;
      this.lastWindup = null;
    }
    if (s.flurry && !s.busy) {
      if (s.target) this.aim(at, s.target, s);
      this.held = HOLD;
    }
    if (this.held > 0) {
      this.held -= dt;
      this.amount += (this.full - this.amount) * Math.min(1, dt * 45);
    } else {
      this.amount *= Math.exp(-dt * (s.busy ? 30 : s.moving ? 18 : 10));
      if (this.amount < 0.5) this.amount = 0;
    }
    return scale(this.dir, this.amount);
  }

  private aim(at: Vec, target: Vec, s: LungeInput): void {
    const d = normalize(sub(target, at));
    if (d.x || d.y) this.dir = d;
    this.full = Math.min(MAX_STEP, Math.max(0, dist(at, target) - s.body - s.reach));
  }
}
