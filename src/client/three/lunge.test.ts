import { describe, expect, it } from 'vitest';
import { Lunge, type LungeInput } from './lunge';

const DT = 1 / 60;
const at = { x: 0, y: 0 };
const base: LungeInput = { windup: null, flurry: false, target: { x: 255, y: 0 }, body: 15, reach: 150, moving: false, busy: false };

/** Winds up over `n` frames to `to`, and says how far out he is at the end. */
function windup(l: Lunge, over: Partial<LungeInput> = {}, to = 1, n = 18): number {
  let x = 0;
  for (let i = 1; i <= n; i++) x = l.step(at, { ...base, ...over, windup: (i / n) * to }, DT).x;
  return x;
}

describe('the step into a melee blow', () => {
  it('puts the weapon on the target exactly when the hit lands, then goes back', () => {
    const l = new Lunge();
    expect(windup(l)).toBeCloseTo(90); // 255 apart, 15 of body, 150 of sword
    expect(l.step(at, base, DT).x).toBeCloseTo(90);
    let x = 0;
    for (let i = 0; i < 40; i++) x = l.step(at, base, DT).x;
    expect(x).toBeLessThan(2);
  });

  it('stays put when the weapon already reaches', () => {
    expect(windup(new Lunge(), { target: { x: 140, y: 0 } })).toBe(0);
  });

  it('comes straight back when the attack is cancelled, and when stunned', () => {
    const l = new Lunge();
    const out = windup(l, {}, 0.6);
    expect(l.step(at, { ...base, moving: true }, DT).x).toBeLessThan(out);
    const s = new Lunge();
    windup(s);
    expect(s.step(at, { ...base, busy: true }, DT).x).toBeLessThan(60);
  });

  it('stays on the target through a flurry', () => {
    const l = new Lunge();
    windup(l);
    let x = 0;
    for (let i = 0; i < 30; i++) x = l.step(at, { ...base, flurry: true }, DT).x;
    expect(x).toBeCloseTo(90);
  });
});
