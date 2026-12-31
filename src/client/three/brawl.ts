import type { Vector3 } from 'three';
import type { Vec } from '../../sim/math';
import { LOW, Shape, easeOut, rand, type Vfx } from './vfx';

/**
 * Effects of the two bruisers: Crescent Maw's blade, blood and river sand, and Ember Warden's
 * fire. Everything here is thrown into the shared particle and ribbon layers, so nothing needs
 * cleaning up when a unit goes away.
 */

const WHITE = 0xffffff;
const BRONZE = 0xffc46b;
const BRONZE_DEEP = 0xb5651d;
const RAGE = 0xff3b22;
const RAGE_LIGHT = 0xffb08a;
const SAND = 0xe3bd76;
const SAND_DEEP = 0x9a6a34;
const DUST = 0x8d7350;
const EMBER = 0xff7a1f;
const EMBER_LIGHT = 0xffd98a;
const EMBER_DEEP = 0xd92e08;
const ASH = 0x3a3036;
const JADE = 0x7dffa8;

/** What a bruiser is showing this frame. */
export interface BrawlState {
  /** Where the business end of the weapon is, in world space, once the model has loaded. */
  weapon: Vector3 | null;
  /** The next basic attack is readied (Savage Rend, Kindled Strike). */
  readied: 'rend' | 'empower' | null;
  /** Enough Fury for a stronger ability. */
  enraged: boolean;
  /** Transformed (Sunken Tyrant). */
  dominus: boolean;
  /** Everburning's resists are up. */
  burning: boolean;
  /** Dodging attacks (Ashen Guard), with the seconds left. */
  evasion: number;
  /** The next attack carries Everburning's bonus. */
  mastery: boolean;
  /** Cutting through on Tearing Rush: which way, and whether Fury drives it. */
  rush: { dir: Vec; empowered: boolean } | null;
  /** In mid-leap. */
  leaping: boolean;
}

export class BrawlFx {
  /** Fractions of a particle owed, by unit and stream. */
  private readonly owed = new Map<string, number>();

  constructor(private readonly fx: Vfx) {}

  // ---------------------------------------------------------------- Crescent Maw

  /** Crescent Reap: the blade goes once round him, `radius` out, red when Fury is spent on it. */
  reap(at: Vec, radius: number, facing: number, h: number, empowered: boolean): void {
    const edge = empowered ? RAGE : BRONZE_DEEP;
    const hot = empowered ? RAGE_LIGHT : BRONZE;
    this.sweep(at, radius, facing, -1, hot, edge, empowered ? 150 : 115, 0.42);
    this.whirl(at, radius * 0.68, facing - 0.5, h * 0.3, -1, WHITE, hot, empowered ? 80 : 60, 0.34);
    if (empowered) this.sweep(at, radius * 0.92, facing + Math.PI, -1, hot, RAGE, 110, 0.42);
    this.fx.hitRing(at, radius, edge, 0.42, 0.7);
    this.fx.groundGlow(at, radius * 0.9, edge, 0.4, empowered ? 0.5 : 0.3);
    this.dust(at, radius * 0.7, empowered ? 26 : 18);
  }

  /** One strike of Savage Rend: a pair of crossing cuts, three claws wide when Fury is behind it. */
  rend(at: Vec, h: number, empowered: boolean): void {
    const color = empowered ? RAGE : BRONZE;
    const lean = rand(-0.4, 0.4);
    const cuts = empowered ? 3 : 2;
    for (let i = 0; i < cuts; i++) this.fx.slash(at, h + (i - (cuts - 1) / 2) * 24, 82, lean + (i % 2 ? Math.PI : 0), color, 0.2, empowered ? 24 : 18);
    this.fx.flash(at, h, empowered ? 170 : 120, color, 0.16);
    this.fx.sparks(at, h, empowered ? 14 : 9, WHITE, color, 440, { size: 22, life: 0.3 });
  }

  /** Any other cut of his landing. */
  cut(at: Vec, h: number, empowered: boolean): void {
    this.fx.slash(at, h, 78, rand(0, Math.PI * 2), empowered ? RAGE : BRONZE, 0.2, 18);
    this.fx.impact(at, h, empowered ? RAGE : BRONZE, 0.8);
  }

  /** The sand of Sunken Tyrant scraping someone nearby. */
  scour(at: Vec, h: number): void {
    this.fx.sparks(at, h, 4, SAND, SAND_DEEP, 200, { size: 14, life: 0.25 });
  }

  /** Sunken Tyrant begins: he roars, and the ground gives way round him. */
  awaken(at: Vec, h: number, radius: number): void {
    for (let k = 0; k < 3; k++) this.fx.groundRing(at, 60, radius * (1 - k * 0.2), k ? SAND : RAGE, 0.6, k * 0.09, 1 - k * 0.2);
    this.fx.groundGlow(at, radius, RAGE, 0.7, 0.6);
    this.fx.shock(at, h * 0.75, 40, radius * 0.8, SAND, 0.45);
    this.fx.pillar(at, 130, h * 2.4, SAND, 0.6);
    this.fx.flash(at, h * 0.6, 340, RAGE_LIGHT, 0.3);
    this.fx.sparks(at, 40, 36, SAND, SAND_DEEP, 700, { size: 30, life: 0.7, up: 300 });
    this.dust(at, radius * 0.7, 30);
  }

  // ---------------------------------------------------------------- Ember Warden

  /** Brazier Leap comes down on someone: fire splashes out. */
  leapHit(at: Vec, h: number): void {
    this.fx.flash(at, h, 230, EMBER, 0.24);
    this.fx.flash(at, h, 90, WHITE, 0.12);
    this.fx.groundRing(at, 30, 120, EMBER, 0.4);
    this.fx.groundGlow(at, 120, EMBER_DEEP, 0.5, 0.6);
    this.flames(at, 60, h * 0.5, 14);
    this.fx.sparks(at, h, 20, EMBER_LIGHT, EMBER_DEEP, 560, { size: 24, life: 0.42, up: 160 });
  }

  /** Kindled Strike, and the empowered attacks of Everburning (the bigger one). */
  kindle(at: Vec, h: number, big: boolean): void {
    this.fx.flash(at, h, big ? 220 : 170, EMBER, 0.22);
    this.fx.flash(at, h, 70, EMBER_LIGHT, 0.14);
    this.fx.shock(at, h, 30, big ? 170 : 120, EMBER, 0.3);
    if (big) this.fx.pillar(at, 60, h * 2.6, EMBER, 0.34);
    this.flames(at, 40, h, big ? 14 : 9);
    this.fx.sparks(at, h, big ? 20 : 13, EMBER_LIGHT, EMBER_DEEP, 520, { size: 24, life: 0.4, up: 120 });
  }

  /** An attack turned aside by the wheeling staff. */
  dodge(at: Vec, h: number, toward: Vec | null): void {
    const p = toward ? { x: at.x + (toward.x - at.x) * 0.3, y: at.y + (toward.y - at.y) * 0.3 } : at;
    this.fx.flash(p, h, 80, EMBER_LIGHT, 0.12);
    this.fx.sparks(p, h, 8, WHITE, EMBER, 360, { size: 16, life: 0.25 });
  }

  /** Ashen Guard's answer, or Everburning's opening swing: a wheel of fire as wide as it hits. */
  fireWheel(at: Vec, radius: number, facing: number, h: number, big: boolean): void {
    this.sweep(at, radius, facing, 1, EMBER_LIGHT, EMBER, big ? 160 : 125, 0.44);
    this.whirl(at, radius * 0.66, facing - 0.4, h * 0.3, 1, EMBER_LIGHT, EMBER, 70, 0.34);
    if (big) this.sweep(at, radius * 0.92, facing + Math.PI, 1, EMBER_LIGHT, EMBER_DEEP, 120, 0.44);
    this.fx.hitRing(at, radius, EMBER, 0.45, 0.7);
    this.fx.groundGlow(at, radius, EMBER_DEEP, 0.55, 0.55);
    // A bed of glow all the way round, tongues of flame standing in it, sparks flung off it.
    const ring = (n: number, spread: number, put: (p: Vec, out: Vec) => void) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.08, 0.08);
        const r = radius * rand(0.83 - spread, 0.83 + spread);
        const out = { x: Math.cos(a), y: Math.sin(a) };
        put({ x: at.x + out.x * r, y: at.y + out.y * r }, out);
      }
    };
    ring(big ? 46 : 38, 0.05, (p) => this.fx.spawn('glow', { at: p, h: rand(12, 30), vh: rand(30, 90), life: rand(0.35, 0.55), size: rand(100, 140), endSize: 0.5, color: EMBER, endColor: EMBER_DEEP, shape: Shape.Glow, alpha: 0.55, rise: 0.08 }));
    ring(big ? 70 : 54, 0.07, (p) => this.fx.spawn('glow', { at: p, h: rand(12, 34), vh: rand(70, 170), life: rand(0.22, 0.42), size: rand(50, 84), endSize: 0.3, color: EMBER, endColor: EMBER_DEEP, shape: Shape.Wisp, alpha: 0.7, rise: 0.15, spin: rand(-3, 3), rot: rand(0, 6) }));
    ring(big ? 40 : 28, 0.1, (p, out) => this.fx.spawn('glow', { at: p, h: rand(10, 40), vx: out.x * rand(10, 70), vy: out.y * rand(10, 70), vh: rand(140, 300), life: rand(0.4, 0.7), size: rand(8, 15), endSize: 0.3, color: EMBER_LIGHT, endColor: EMBER, shape: Shape.Mote, gravity: 260 }));
  }

  /** Health won back from the fight. */
  heal(at: Vec, h: number): void {
    for (let i = 0; i < 9; i++) this.fx.spawn('glow', { at: this.near(at, 55), h: rand(0.1, 0.7) * h, vh: rand(90, 190), life: rand(0.45, 0.7), size: rand(14, 24), endSize: 0.3, color: WHITE, endColor: JADE, shape: i % 3 ? Shape.Mote : Shape.Star });
  }

  // ---------------------------------------------------------------- lasting

  /** Everything a bruiser gives off while its buffs are up. Call it every frame. */
  unit(id: number, at: Vec, lift: number, h: number, radius: number, s: BrawlState, dt: number): void {
    const emit = (stream: string, rate: number, fn: () => void) => {
      const key = `${id}:${stream}`;
      let n = (this.owed.get(key) ?? 0) + rate * dt;
      for (; n >= 1; n--) fn();
      this.owed.set(key, n);
    };
    const tip = s.weapon && { at: { x: s.weapon.x, y: s.weapon.z }, h: s.weapon.y };

    if (s.dominus) {
      // Sand wheeling round him at the edge of what it scours, and rage rising off his back.
      emit('sand', 34, () => {
        const a = rand(0, Math.PI * 2);
        const r = rand(0.45, 1) * 355;
        this.fx.spawn('glow', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: rand(6, 60), vx: Math.sin(a) * 230, vy: -Math.cos(a) * 230, vh: rand(10, 60), life: rand(0.5, 0.8), size: rand(14, 26), endSize: 0.4, color: SAND, endColor: SAND_DEEP, shape: Shape.Wisp, alpha: 0.75 });
      });
      emit('haze', 7, () => this.fx.spawn('smoke', { at: this.near(at, 300), h: rand(10, 40), vh: rand(15, 45), life: rand(0.8, 1.2), size: rand(70, 120), endSize: 1.5, color: DUST, alpha: 0.2, shape: Shape.Puff, rise: 0.3 }));
      emit('rage', 14, () => this.fx.spawn('glow', { at: this.near(at, radius * 0.8), h: lift + rand(0.4, 0.95) * h, vh: rand(80, 170), life: rand(0.4, 0.65), size: rand(16, 28), endSize: 0.2, color: RAGE_LIGHT, endColor: RAGE, shape: Shape.Mote }));
    } else if (s.enraged) {
      emit('rage', 5, () => this.fx.spawn('glow', { at: this.near(at, radius * 0.7), h: lift + rand(0.4, 0.9) * h, vh: rand(60, 130), life: rand(0.35, 0.55), size: rand(12, 20), endSize: 0.2, color: RAGE_LIGHT, endColor: RAGE, shape: Shape.Mote }));
    }

    if (tip && s.readied === 'rend') {
      const color = s.enraged ? RAGE : BRONZE;
      emit('edge', 30, () => this.fx.spawn('glow', { at: this.near(tip.at, 45), h: tip.h + rand(-30, 30), vh: rand(20, 70), life: rand(0.2, 0.35), size: rand(20, 36), endSize: 0.2, color: WHITE, endColor: color, shape: Shape.Star }));
    }

    if (s.rush) {
      const { dir, empowered } = s.rush;
      const color = empowered ? RAGE : BRONZE;
      emit('rush', 46, () => this.fx.spawn('glow', { at: this.near(at, radius * 0.9), h: lift + rand(0.15, 0.8) * h, vx: -dir.x * 260, vy: -dir.y * 260, life: rand(0.2, 0.32), size: rand(24, 44), endSize: 0.2, color: WHITE, endColor: color, shape: Shape.Mote }));
      emit('kick', 24, () => this.fx.spawn('smoke', { at: this.near(at, 40), h: 14, vx: -dir.x * 90, vy: -dir.y * 90, vh: rand(20, 50), life: rand(0.45, 0.7), size: rand(50, 80), endSize: 1.6, color: DUST, alpha: 0.32, shape: Shape.Puff, rise: 0.2 }));
    }

    // Ember Warden's brazier: a few sparks always, a blaze when the next blow carries it.
    if (tip && (s.readied === 'empower' || s.mastery || s.leaping || s.evasion > 0 || s.burning)) {
      const hot = s.readied === 'empower' || s.mastery;
      emit('blaze', hot ? 44 : 26, () => this.fx.spawn('glow', { at: this.near(tip.at, hot ? 22 : 15), h: tip.h + rand(-14, 14), vh: rand(50, 140), life: rand(0.22, 0.42), size: hot ? rand(46, 78) : rand(30, 50), endSize: 0.2, color: EMBER, endColor: EMBER_DEEP, shape: Shape.Glow, alpha: 0.8, rise: 0.12 }));
      emit('spark', hot ? 16 : 8, () => this.fx.spawn('glow', { at: this.near(tip.at, 20), h: tip.h, vx: rand(-70, 70), vy: rand(-70, 70), vh: rand(90, 200), life: rand(0.35, 0.6), size: rand(7, 12), endSize: 0.4, color: EMBER_LIGHT, endColor: EMBER, shape: Shape.Mote, drag: 1.5 }));
    }

    if (s.evasion > 0) {
      // Ash and embers carried round by the staff, quicker as the answer nears.
      const speed = 320 + 200 * Math.max(0, 1 - s.evasion);
      emit('ash', 34, () => {
        const a = rand(0, Math.PI * 2);
        const r = radius + rand(10, 45);
        this.fx.spawn('glow', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: lift + rand(0.1, 0.8) * h, vx: -Math.sin(a) * speed, vy: Math.cos(a) * speed, vh: rand(10, 50), life: rand(0.2, 0.34), size: rand(16, 28), endSize: 0.3, color: EMBER_LIGHT, endColor: EMBER, shape: Shape.Mote });
      });
      emit('cinder', 9, () => this.fx.spawn('smoke', { at: this.near(at, radius), h: lift + rand(0.2, 0.7) * h, vh: rand(20, 60), life: rand(0.4, 0.7), size: rand(40, 64), endSize: 1.4, color: ASH, alpha: 0.28, shape: Shape.Puff, rise: 0.25 }));
    }

    if (s.burning) {
      emit('hearth', 16, () => this.fx.spawn('glow', { at: this.near(at, radius * 1.1), h: rand(6, 30), vh: rand(40, 110), life: rand(0.4, 0.65), size: rand(60, 95), endSize: 0.4, color: EMBER, endColor: EMBER_DEEP, shape: Shape.Glow, alpha: 0.45, rise: 0.2 }));
      emit('cinders', 12, () => this.fx.spawn('glow', { at: this.near(at, radius * 1.1), h: rand(10, 60), vh: rand(120, 240), life: rand(0.5, 0.8), size: rand(8, 14), endSize: 0.3, color: EMBER_LIGHT, endColor: EMBER, shape: Shape.Mote }));
    }
  }

  /** Forgets a unit that has left the match. */
  forget(id: number): void {
    for (const key of this.owed.keys()) if (key.startsWith(`${id}:`)) this.owed.delete(key);
  }

  // ---------------------------------------------------------------- shared

  /** The blade of a spin that hits out to `radius`: low over the ground, its outer edge on that circle. */
  private sweep(at: Vec, radius: number, from: number, way: 1 | -1, color: number, endColor: number, width: number, life: number): void {
    // The light of a ribbon is gone by the last fifth of its half-width.
    this.whirl(at, radius - width * 0.4, from, LOW, way, color, endColor, width, life);
  }

  /** A blade's path right round someone, `way` 1 or -1, drawn as an arc chasing its own tail. */
  private whirl(at: Vec, r: number, from: number, h: number, way: 1 | -1, color: number, endColor: number, width: number, life: number): void {
    const arc = 2.6;
    this.fx.lines.add({
      life,
      width: (u, t) => width * Math.sin(Math.PI * Math.min(1, u * 1.05)) * (1 - 0.4 * t),
      color,
      endColor,
      profile: 'head',
      rise: 0.03,
      hold: 0.45,
      path: (u, t, out) => {
        const turned = Math.PI * 2.1 * easeOut(Math.min(1, t * 1.35));
        const a = from + way * Math.max(0, turned - arc * (1 - u));
        out.set(at.x + Math.cos(a) * r, h + h * 0.25 * Math.sin(a * 2), at.y + Math.sin(a) * r);
      },
    });
  }

  private flames(at: Vec, spread: number, h: number, count: number): void {
    for (let i = 0; i < count; i++) this.fx.spawn('glow', { at: this.near(at, spread), h: rand(0.3, 1) * h, vh: rand(90, 220), vx: rand(-60, 60), vy: rand(-60, 60), life: rand(0.3, 0.55), size: rand(70, 120), endSize: 0.2, color: EMBER, endColor: EMBER_DEEP, shape: Shape.Flame, rise: 0.1 });
  }

  private dust(at: Vec, r: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.15, 0.15);
      const v = rand(60, 160);
      this.fx.spawn('smoke', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: rand(8, 24), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vh: rand(15, 50), life: rand(0.5, 0.85), size: rand(55, 95), endSize: 1.6, color: DUST, alpha: 0.3, shape: Shape.Puff, rise: 0.15, drag: 2 });
    }
  }

  private near(at: Vec, r: number): Vec {
    const a = rand(0, Math.PI * 2);
    const d = Math.sqrt(Math.random()) * r;
    return { x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d };
  }
}
