import { AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, NormalBlending, Sprite, TetrahedronGeometry, Vector3, type MeshBasicMaterial } from 'three';
import type { Vec } from '../../sim/math';
import { BarrageBody } from './barrage';
import { Shape, clamp01, easeOut, p3, rand, type P3, type Vfx } from './vfx';

/**
 * The two artillery ultimates, timed and sized after League's originals (Trueshot Barrage and
 * Rite of the Arcane) with our own shapes and textures.
 *
 * Skyline Barrage: over the one second cast, blades of light fan out of the gauntlet, curl
 * round and draw a bow of light with a golden arrow on it; the release throws a burning
 * crescent (see barrage.ts) and blows the bow away behind him.
 *
 * Rite of Ascension: his body comes apart into raw energy for the whole channel, and every
 * shot is a bolt that leaves his chest, climbs out of sight and comes down on its target.
 */

// ---------------------------------------------------------------- the barrage's bow

const BOW_LIGHT = 0xeafcff;
const BOW_CYAN = 0x58d6ff;
const BOW_TEAL = 0x2fb8c9;
const GOLD = 0xffc23d;
const GOLD_LIGHT = 0xffeeb0;
const GOLD_DEEP = 0xff8a1c;

/** When each part of the bow shows, as fractions of the cast. */
const FEATHERS_AT = 0.26;
const LIMBS_AT = 0.42;
const TENDRILS_AT = 0.52;
const ARROW_AT = 0.62;
/** Seconds the bow takes to blow away once the arrow is loosed. */
const BLOWN = 0.11;

/** One side of the bow, from the grip out to its hooked tip: forward, sideways, up. */
const LIMB: readonly [number, number, number][] = [
  [44, 0, 0],
  [58, 34, 4],
  [44, 72, 8],
  [8, 100, 12],
  [-22, 122, 16],
  [-14, 150, 20],
  [14, 160, 22],
];

/** A point along the limb, v from 0 (grip) to 1 (tip): Catmull-Rom through its knots. */
function limbAt(v: number, out: [number, number, number]): void {
  const n = LIMB.length - 1;
  const x = clamp01(v) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const t = x - i;
  const a = LIMB[Math.max(0, i - 1)];
  const b = LIMB[i];
  const c = LIMB[i + 1];
  const d = LIMB[Math.min(n, i + 2)];
  for (let k = 0; k < 3; k++) {
    out[k] = 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
  }
}

interface BowRig {
  at: Vec;
  dir: Vec;
  h: number;
  /** Fraction of the cast gone, smoothed between sim ticks. */
  k: number;
  seconds: number;
  /** Seconds since the arrow was loosed, or since the cast was broken off. */
  loosed: number;
  broken: number;
  root: Group;
  gauntlet: Sprite;
  tip: Sprite;
  tipCore: Sprite;
  arrow: Group;
  stage: number;
  acc: number;
  seen: boolean;
}

// ---------------------------------------------------------------- the rite's channel and shots

const RITE_CYAN = 0x4fd0ff;
const RITE_LIGHT = 0xd4f6ff;
const RITE_BLUE = 0x1f6bff;
const RITE_VIOLET = 0x8a4dff;
const RITE_DARK = 0x1b1233;

/** Where on his body the energy is, and the shots leave from, as a fraction of his height. */
export const RITE_CHEST = 0.66;
/** How high a shot climbs above the straight line to its target: League's 0.6 s under a gravity of 19000. */
const APEX = 855;
/** Seconds of flight the trail behind a shot covers. */
const TRAIL = 0.36;
/** Seconds the energy gathers before he comes apart. */
const GATHER = 0.32;
const SHARDS = 14;

interface ChannelRig {
  /** Seconds into the channel. */
  age: number;
  /** 1 while channeling, falling to 0 as he pulls himself back together. */
  power: number;
  on: boolean;
  burst: boolean;
  root: Group;
  halo: Sprite;
  core: Sprite;
  star: Sprite;
  shards: { mesh: Mesh; a: number; r: number; y: number; spin: Vector3; phase: number }[];
  acc: Record<string, number>;
  seen: boolean;
}

interface ShotRig {
  from: P3;
  to: P3;
  total: number;
  age: number;
  root: Group;
  halo: Sprite;
  core: Sprite;
  star: Sprite;
  ground: Mesh;
  acc: number;
  zaps: number;
  seen: boolean;
}

/** What the renderer passes for each shot in the air. */
export interface RiteShotFx {
  id: number;
  from: Vec;
  pos: Vec;
  /** Height it leaves from. */
  h: number;
  /** Flight gone, 0 to 1, and how long all of it takes. */
  k: number;
  total: number;
}

/** A jagged line's offset at x: straight runs between random corners, the same every time. */
function jag(x: number, seed: number): number {
  const i = Math.floor(x);
  const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  return hash(i) + (hash(i + 1) - hash(i)) * (x - i);
}

/** A shot's place at fraction k of its flight. */
function arcAt(s: { from: P3; to: P3 }, k: number, out: P3): void {
  out.x = s.from.x + (s.to.x - s.from.x) * k;
  out.z = s.from.z + (s.to.z - s.from.z) * k;
  out.y = s.from.y + (s.to.y - s.from.y) * k + 4 * APEX * k * (1 - k);
}

/** A flat kite, long toward +X: the arrow's head. */
function arrowhead(): BufferGeometry {
  const g = new BufferGeometry();
  const p = [62, 0, 0, 0, 0, 26, -26, 0, 0, 0, 0, -26, 4, 10, 0];
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setIndex([0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0]);
  g.computeVertexNormals();
  return g;
}

export class UltFx {
  private readonly bows = new Map<number, BowRig>();
  private readonly channels = new Map<number, ChannelRig>();
  private readonly shotRigs = new Map<number, ShotRig>();
  private readonly shardGeometry = new TetrahedronGeometry(1);
  private readonly shardLight = new MeshStandardMaterial({ color: 0xd5e2f7, emissive: 0x2a5fae, emissiveIntensity: 0.5, roughness: 0.5, flatShading: true });
  private readonly shardDark = new MeshStandardMaterial({ color: 0x46536e, emissive: 0x123a78, emissiveIntensity: 0.5, roughness: 0.8, flatShading: true });
  private readonly arrowGeometry = arrowhead();
  private readonly shell = new CylinderGeometry(1, 1, 1, 72, 1, true).translate(0, 0.5, 0);

  constructor(private readonly fx: Vfx) {}

  private sprite(map: 'glow' | 'star', color: number, order: number): Sprite {
    const s = new Sprite(this.fx.spriteMat(this.fx.tex[map], color, false));
    s.renderOrder = order;
    return s;
  }

  /**
   * The pieces with shaders of their own (the lit shards, the barrage's fire). Put these in the
   * scene while it is compiled, so the first ultimate doesn't stutter. They are never disposed,
   * which keeps the shaders loaded.
   */
  warmUp(): Group {
    const root = new Group();
    root.add(new BarrageBody(320, 2000).root);
    for (const material of [this.shardLight, this.shardDark]) {
      const m = new Mesh(this.shardGeometry, material);
      m.castShadow = true;
      root.add(m);
    }
    return root;
  }

  // ---------------------------------------------------------------- Skyline Barrage

  /**
   * The bow a champion is drawing this frame, or null when it isn't. `k` is how much of the
   * cast is gone. Call for every unit, then finish the frame with step().
   */
  bow(id: number, at: Vec, h: number, state: { k: number; seconds: number; dir: Vec } | null, dt: number): void {
    let b = this.bows.get(id);
    if (!b) {
      if (!state) return;
      const root = new Group();
      const gauntlet = this.sprite('glow', BOW_CYAN, 8);
      const tip = this.sprite('glow', GOLD, 8);
      const tipCore = this.sprite('star', GOLD_LIGHT, 9);
      const arrow = new Group();
      const head = new Mesh(this.arrowGeometry, this.fx.flatMat(this.fx.tex.glow, GOLD, NormalBlending));
      const hot = new Mesh(this.arrowGeometry, this.fx.flatMat(this.fx.tex.glow, 0xffffff));
      for (const m of [head, hot]) {
        (m.material as MeshBasicMaterial).map = null;
        m.renderOrder = 7;
      }
      hot.scale.set(0.62, 1.2, 0.5);
      hot.position.x = 4;
      arrow.add(head, hot);
      root.add(gauntlet, tip, tipCore, arrow);
      this.fx.root.add(root);
      b = { at, dir: state.dir, h, k: state.k, seconds: state.seconds, loosed: -1, broken: -1, root, gauntlet, tip, tipCore, arrow, stage: 0, acc: 0, seen: true };
      this.bows.set(id, b);
    }
    b.seen = true;
    b.at = at;
    b.h = h;
    if (state && b.loosed < 0) {
      b.broken = -1;
      b.dir = state.dir;
      // Runs on its own clock, so it moves smoothly between sim ticks, corrected if it strays.
      b.k = Math.min(1, b.k + dt / b.seconds);
      if (Math.abs(b.k - state.k) > 0.08) b.k = state.k;
    } else if (b.loosed < 0 && b.broken < 0) {
      b.broken = 0;
    }
  }

  /** From the bow's own axes (forward, sideways, up) to the world. */
  private local(b: BowRig, f: number, s: number, u: number, out: Vector3): Vector3 {
    return out.set(b.at.x + b.dir.x * f - b.dir.y * s, b.h + u, b.at.y + b.dir.y * f + b.dir.x * s);
  }

  /** How much of the bow is left once it's loosed or broken off. */
  private bowLeft(b: BowRig): number {
    if (b.loosed >= 0) return clamp01(1 - b.loosed / BLOWN);
    if (b.broken >= 0) return clamp01(1 - b.broken / 0.12);
    return 1;
  }

  private stepBow(id: number, b: BowRig, dt: number): void {
    const fx = this.fx;
    if (b.loosed >= 0) b.loosed += dt;
    if (b.broken >= 0) b.broken += dt;
    const over = b.loosed > BLOWN || b.broken > 0.2;
    if (!b.seen || over) {
      if (b.loosed < 0) b.broken = 1;
      fx.dropGroup(b.root);
      this.bows.delete(id);
      return;
    }
    b.seen = false;
    const live = b.loosed < 0 && b.broken < 0;
    const time = fx.time;
    if (live) {
      if (b.stage < 1 && b.k >= FEATHERS_AT) {
        b.stage = 1;
        this.feathers(b);
      }
      if (b.stage < 2 && b.k >= LIMBS_AT) {
        b.stage = 2;
        this.limbs(b);
      }
      if (b.stage < 3 && b.k >= TENDRILS_AT) {
        b.stage = 3;
        this.tendrils(b);
      }
      b.acc += (55 + 60 * b.k) * dt;
      while (b.acc >= 1) {
        b.acc -= 1;
        // Gold glints whirling round him, drawn in toward the arrow as it forms.
        const a = Math.random() * Math.PI * 2;
        const r = rand(35, 75);
        const pull = b.k > ARROW_AT ? 120 : 30;
        fx.spawn('over', {
          at: { x: b.at.x + Math.cos(a) * r, y: b.at.y + Math.sin(a) * r },
          h: b.h + rand(-45, 60),
          vx: -Math.sin(a) * 120 - Math.cos(a) * pull,
          vy: Math.cos(a) * 120 - Math.sin(a) * pull,
          vh: rand(20, 90),
          life: rand(0.25, 0.45),
          size: rand(9, 18),
          endSize: 0.2,
          color: GOLD_LIGHT,
          endColor: GOLD,
          shape: Math.random() < 0.4 ? Shape.Star : Shape.Mote,
        });
      }
    }
    const v = new Vector3();
    const beat = 0.5 + 0.5 * Math.cos((b.k * b.seconds * Math.PI * 2) / 0.7);
    const left = this.bowLeft(b);
    this.local(b, 30, 0, 0, b.gauntlet.position);
    b.gauntlet.scale.setScalar(70 + 60 * beat + 40 * b.k);
    b.gauntlet.material.opacity = (0.35 + 0.35 * beat) * left * clamp01(b.k * 8);
    // The arrow: grows on the string, is drawn back, then burns brighter and brighter.
    const grown = easeOut(clamp01((b.k - ARROW_AT) / 0.18));
    const hot = clamp01((b.k - 0.8) / 0.2);
    const draw = -26 * easeOut(clamp01((b.k - ARROW_AT) / 0.3));
    const shown = live && grown > 0;
    b.arrow.visible = b.tip.visible = b.tipCore.visible = shown;
    if (!shown) return;
    const pulse = 1 + 0.14 * hot * Math.sin(time * 38);
    this.local(b, 92 + draw + 18 * hot, 0, 4, v);
    b.arrow.position.copy(v);
    b.arrow.rotation.y = -Math.atan2(b.dir.y, b.dir.x);
    b.arrow.scale.set(grown * (1 + 0.45 * hot) * pulse, 1, grown * (1 + 0.1 * hot));
    b.tip.position.copy(v);
    b.tip.scale.setScalar((90 + 110 * hot) * grown * pulse);
    b.tip.material.opacity = 0.55 + 0.35 * hot;
    this.local(b, 122 + draw + 26 * hot, 0, 6, b.tipCore.position);
    b.tipCore.scale.setScalar((40 + 70 * hot) * grown * pulse);
    b.tipCore.material.rotation = time * 1.4;
  }

  /** Blades of light thrown out of the gauntlet, away from the target, curling as they go. */
  private feathers(b: BowRig): void {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const spread = ((i + 0.5) / n - 0.5) * 2; // -1 to 1 across the fan
      const a0 = Math.PI + spread * 1.75;
      const curl = Math.sign(spread) * rand(0.35, 0.8);
      const reach = rand(165, 225);
      const lift = rand(35, 105);
      const size = rand(17, 25);
      for (const [color, end, w] of [[BOW_CYAN, BOW_TEAL, 1.7], [0xffffff, BOW_LIGHT, 0.75]] as const) {
        this.fx.linesOver.add({
          life: 0.42,
          delay: i % 2 ? 0.03 : 0,
          rise: 0.05,
          hold: 0.55,
          width: (u) => size * w * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.8) * (b.broken >= 0 ? this.bowLeft(b) : 1),
          color,
          endColor: end,
          profile: 'flat',
          path: (u, t, out) => {
            // Root and tip leave together; the root lets go of the hand and follows.
            const tip = reach * easeOut(clamp01(t / 0.35)) + 26 * t;
            const root = 16 + (reach - 70) * easeOut(clamp01((t - 0.2) / 0.6));
            const r = root + (tip - root) * u;
            const a = a0 + curl * Math.pow(r / reach, 2) * (0.6 + t);
            this.local(b, 20 + Math.cos(a) * r, Math.sin(a) * r, 8 + lift * Math.pow(r / reach, 1.4), out);
          },
        });
      }
    }
  }

  /** The bow itself: two horned limbs growing out from the grip, and the string between them. */
  private limbs(b: BowRig): void {
    const fx = this.fx;
    const left = (1 - LIMBS_AT) * b.seconds;
    const life = left + BLOWN + 0.1;
    const formed = () => clamp01((b.k - LIMBS_AT) / 0.3);
    const p: [number, number, number] = [0, 0, 0];
    const place = (v: number, side: number, off: number, out: Vector3) => {
      limbAt(v, p);
      // Drawn: the tips come back and in. Loosed: the limbs are blown out and away behind him.
      const drawn = easeOut(clamp01((b.k - ARROW_AT) / 0.3));
      const gone = b.loosed >= 0 ? b.loosed / BLOWN : 0;
      const rough = (1 - formed()) * 26 + gone * 34;
      const f = p[0] - 16 * drawn * v + off + jag(v * 7 + fx.time * 9, side + 3) * rough - gone * (90 + 150 * v);
      const s = (p[1] * (1 - 0.07 * drawn) + jag(v * 7 + fx.time * 8, side + 9) * rough * 0.6) * (1 + 0.9 * gone);
      this.local(b, f, s * side, p[2] + gone * 40 * v, out);
    };
    for (const side of [-1, 1]) {
      for (const [w, color, end, off, alpha] of [[52, BOW_CYAN, BOW_TEAL, 0, 0.45], [34, BOW_CYAN, BOW_CYAN, -3, 0.9], [22, 0xffffff, BOW_LIGHT, 2, 1]] as const) {
        fx.linesOver.add({
          life,
          rise: 0.06,
          hold: 1,
          alpha,
          color,
          endColor: end,
          profile: () => this.bowLeft(b),
          // Thick at the belly of the limb, drawn out to a point at its tip.
          width: (u) => w * (0.12 + 1.15 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.2 + u * 0.8)), 1.3)) * (0.9 + 0.1 * Math.sin(fx.time * 31 + u * 5)),
          path: (u, _t, out) => place(u * easeOut(formed()), side, off, out),
        });
      }
      // Barbs breaking the outline, so it reads as a horned bow and not a plain arc.
      for (const [v, len, sweep] of [[0.3, 40, 0.5], [0.62, 52, -0.35]] as const) {
        fx.linesOver.add({
          life,
          rise: 0.06,
          hold: 1,
          color: 0xffffff,
          endColor: BOW_LIGHT,
          profile: 'flat',
          width: (u) => 24 * (1 - u) * this.bowLeft(b) * clamp01((formed() - v) * 5),
          path: (u, _t, out) => {
            place(v, side, 0, out);
            const f = len * u;
            out.x += b.dir.x * f - b.dir.y * side * f * sweep;
            out.z += b.dir.y * f + b.dir.x * side * f * sweep;
          },
        });
      }
      // The string, drawn back to his hand with the arrow on it.
      fx.linesOver.add({
        life,
        rise: 0.05,
        hold: 1,
        color: GOLD_LIGHT,
        endColor: GOLD_LIGHT,
        profile: 'flat',
        width: () => (b.loosed >= 0 ? 0 : 6 * clamp01((formed() - 0.85) * 7) * this.bowLeft(b)),
        path: (u, _t, out) => {
          limbAt(1, p);
          const drawn = easeOut(clamp01((b.k - ARROW_AT) / 0.3));
          const f = p[0] - 16 * drawn;
          this.local(b, f + (-14 - 34 * drawn - f) * (1 - u), p[1] * (1 - 0.07 * drawn) * u * side, p[2] * u, out);
        },
      });
    }
    // The shaft.
    fx.linesOver.add({
      life: left,
      rise: 0.02,
      hold: 1,
      color: GOLD_LIGHT,
      endColor: GOLD,
      profile: 'flat',
      width: () => 11 * clamp01((b.k - ARROW_AT) / 0.12) * this.bowLeft(b) * (b.loosed >= 0 ? 0 : 1),
      path: (u, _t, out) => {
        const drawn = easeOut(clamp01((b.k - ARROW_AT) / 0.3));
        this.local(b, -14 - 34 * drawn + (92 + 14) * u, 0, 3, out);
      },
    });
  }

  /** The blades come back round in front of him and pour into the arrow's point. */
  private tendrils(b: BowRig): void {
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1;
      const a = Math.PI - side * rand(0.3, 1.5);
      const r = rand(150, 215);
      const p0 = [Math.cos(a) * r, Math.sin(a) * r, rand(40, 110)];
      const p1 = [rand(20, 110), side * rand(110, 190), rand(20, 70)];
      const p2 = [88, 0, 4];
      const w = rand(12, 20);
      this.fx.linesOver.add({
        life: 0.3 * b.seconds,
        delay: (i >> 1) * 0.025,
        rise: 0.15,
        hold: 0.8,
        color: BOW_LIGHT,
        endColor: GOLD,
        profile: 'head',
        width: (u) => w * Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 0.8) * this.bowLeft(b),
        path: (u, t, out) => {
          const k = clamp01(t * 1.55 - 0.55 * (1 - u));
          const q = 1 - k;
          const c = [0, 1, 2].map((d) => q * q * p0[d] + 2 * q * k * p1[d] + k * k * p2[d]);
          this.local(b, c[0], c[1], c[2], out);
        },
      });
    }
  }

  /** The arrow is loosed: a burst of gold ahead, the bow torn to feathers and blown back. */
  barrageRelease(id: number, at: Vec, dir: Vec, h: number): void {
    const fx = this.fx;
    const b = this.bows.get(id);
    if (b) {
      b.loosed = 0;
      b.dir = dir;
    }
    const ahead = (d: number) => ({ x: at.x + dir.x * d, y: at.y + dir.y * d });
    fx.flash(ahead(80), h, 330, GOLD_DEEP, 0.24);
    fx.flash(ahead(80), h, 210, GOLD, 0.2);
    fx.flash(ahead(70), h, 110, 0xffffff, 0.13);
    fx.groundGlow(ahead(110), 230, GOLD_DEEP, 0.45, 0.6);
    const v = new Vector3();
    const axis = { at, dir, h } as BowRig;
    // Teal feathers of the bow, torn off and falling away behind.
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1;
      const s0 = rand(30, 130);
      const back = rand(130, 260);
      const out1 = rand(40, 130);
      const len = rand(50, 95);
      const up = rand(-10, 40);
      fx.linesOver.add({
        life: rand(0.35, 0.6),
        rise: 0.04,
        hold: 0.3,
        width: (u, t) => 26 * Math.sin(Math.PI * u) * (1 - 0.5 * t),
        color: BOW_LIGHT,
        endColor: BOW_TEAL,
        profile: 'flat',
        path: (u, t, out) => {
          const e = easeOut(t);
          this.local(axis, 20 - back * e - len * u, side * (s0 + out1 * e + 14 * Math.sin(u * 3)), up - 50 * t * t, out);
        },
      });
    }
    for (let i = 0; i < 46; i++) {
      // Sparks thrown back hard, then hanging in the air around him.
      const spread = rand(-1.1, 1.1);
      const speed = rand(250, 1500) * (1 - Math.abs(spread) * 0.4);
      const c = Math.cos(spread) * -speed;
      const s = Math.sin(spread) * speed;
      this.local(axis, 40, 0, rand(-20, 30), v);
      const teal = i % 3 === 0;
      fx.spawn('over', {
        at: { x: v.x, y: v.z },
        h: v.y,
        vx: dir.x * c - dir.y * s,
        vy: dir.y * c + dir.x * s,
        vh: rand(-60, 220),
        life: rand(0.35, 1),
        size: rand(9, 20),
        endSize: 0.2,
        color: teal ? BOW_LIGHT : GOLD_LIGHT,
        endColor: teal ? BOW_TEAL : GOLD,
        shape: i % 4 ? Shape.Mote : Shape.Star,
        drag: 7,
        gravity: 90,
      });
    }
  }

  /** The barrage burns through someone: a sunburst, its sparks carried on along the flight. */
  barrageHit(at: Vec, h: number, dir: Vec): void {
    const fx = this.fx;
    fx.flash(at, h, 300, GOLD_DEEP, 0.4);
    fx.flash(at, h, 190, GOLD_LIGHT, 0.28);
    fx.flash(at, h, 90, 0xffffff, 0.2);
    fx.shock(at, h, 30, 150, GOLD, 0.28, 0, 0.8);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand(-0.2, 0.2);
      const len = rand(90, 150);
      const tilt = rand(-0.2, 0.7);
      fx.linesOver.add({
        life: rand(0.16, 0.26),
        rise: 0.05,
        width: (u) => 13 * (1 - u),
        color: 0xffffff,
        endColor: GOLD,
        profile: 'flat',
        path: (u, t, out) => {
          const d = 18 + len * easeOut(t) * (0.35 + 0.65 * u);
          out.set(at.x + Math.cos(a) * Math.cos(tilt) * d, h + Math.sin(tilt) * d, at.y + Math.sin(a) * Math.cos(tilt) * d);
        },
      });
    }
    for (let i = 0; i < 34; i++) {
      const spread = rand(-0.5, 0.5);
      const v = rand(300, 1900);
      const c = Math.cos(spread) * v;
      const s = Math.sin(spread) * v;
      fx.spawn('over', {
        at: { x: at.x + rand(-25, 25), y: at.y + rand(-25, 25) },
        h: h + rand(-45, 45),
        vx: dir.x * c - dir.y * s,
        vy: dir.y * c + dir.x * s,
        vh: rand(-60, 200),
        life: rand(0.35, 0.95),
        size: rand(12, 26),
        endSize: 0.2,
        color: GOLD_LIGHT,
        endColor: i % 2 ? GOLD : GOLD_DEEP,
        shape: i % 3 ? Shape.Mote : Shape.Star,
        drag: 8,
        gravity: 120,
      });
    }
  }

  // ---------------------------------------------------------------- Rite of Ascension

  /**
   * Dresses a channeling caster: a storm of energy where his body was, his plates circling
   * it. `channel` is the seconds since it began, or null. Call for every unit.
   */
  channel(id: number, at: Vec, lift: number, h: number, channel: number | null, dt: number): void {
    const fx = this.fx;
    let c = this.channels.get(id);
    if (!c) {
      if (channel === null) return;
      const root = new Group();
      const halo = this.sprite('glow', RITE_BLUE, 7);
      const star = this.sprite('star', RITE_CYAN, 7);
      const core = this.sprite('glow', RITE_LIGHT, 8);
      root.add(halo, star, core);
      const shards = Array.from({ length: SHARDS }, (_, i) => {
        const mesh = new Mesh(this.shardGeometry, i % 3 ? this.shardLight : this.shardDark);
        const s = rand(9, 17) * (i % 5 === 0 ? 1.5 : 1);
        mesh.scale.set(s, s * rand(0.3, 0.5), s * rand(0.6, 1));
        mesh.castShadow = true;
        root.add(mesh);
        return { mesh, a: (i / SHARDS) * Math.PI * 2 + rand(-0.25, 0.25), r: rand(82, 138), y: rand(0.1, 1.05), spin: new Vector3(rand(-2, 2), rand(-2, 2), rand(-2, 2)), phase: rand(0, 6) };
      });
      fx.root.add(root);
      c = { age: channel, power: 0, on: true, burst: channel > GATHER + 0.2, root, halo, core, star, shards, acc: {}, seen: true };
      this.channels.set(id, c);
    }
    c.seen = true;
    c.on = channel !== null;
    if (channel !== null) {
      c.age += dt;
      if (Math.abs(c.age - channel) > 0.15) c.age = channel;
    }
    const time = fx.time;
    const hot = clamp01((c.age - GATHER) / 0.12);
    c.power += ((c.on ? 1 : 0) - c.power) * Math.min(1, dt * (c.on ? 9 : 11));
    const p = c.power;
    c.root.position.set(at.x, lift, at.y);
    const mid = h * RITE_CHEST;
    const chest = lift + mid;
    const flick = 0.88 + 0.12 * Math.sin(time * 41) * Math.sin(time * 17);
    for (const s of [c.halo, c.star, c.core]) s.position.set(0, mid, 0);
    c.halo.scale.setScalar((110 + 170 * hot) * flick);
    c.halo.material.opacity = p * (0.35 + 0.45 * hot);
    c.star.scale.setScalar(hot * (250 + 60 * Math.sin(time * 29)) * flick);
    c.star.material.rotation = time * 0.9;
    c.star.material.opacity = p * 0.9 * hot;
    c.core.scale.setScalar((36 + 44 * c.age * clamp01(1 - hot) * 3 + 34 * hot) * flick);
    c.core.material.opacity = p * 0.9;
    // The plates: flung out as he comes apart, circling, drawn back in when it ends.
    const out = Math.min(1, Math.max(0, (c.age - GATHER) / 0.3));
    const thrown = out <= 0 ? 0 : 1 + 2.2 * Math.pow(out - 1, 3) + 1.2 * Math.pow(out - 1, 2);
    for (const s of c.shards) {
      const a = s.a + c.age * 0.85;
      const r = s.r * thrown * p;
      s.mesh.visible = thrown * p > 0.15;
      s.mesh.position.set(Math.cos(a) * r, mid + (h * s.y - mid) * thrown * p + 7 * Math.sin(time * 1.9 + s.phase), Math.sin(a) * r);
      s.mesh.rotation.set(s.phase + s.spin.x * time, s.spin.y * time, s.phase * 2 + s.spin.z * time);
    }
    const emit = (key: string, rate: number, fn: () => void) => {
      c!.acc[key] = (c!.acc[key] ?? 0) + rate * dt;
      while (c!.acc[key] >= 1) {
        c!.acc[key] -= 1;
        fn();
      }
    };
    if (!c.on) return;
    const heart = p3(at, chest);
    if (c.age < GATHER) {
      // Gathering: power pulled in from all round.
      emit('pull', 110, () => {
        const a = Math.random() * Math.PI * 2;
        const tilt = rand(-0.6, 0.9);
        const r = rand(110, 190);
        const life = rand(0.16, 0.28);
        const d = { x: Math.cos(a) * Math.cos(tilt), y: Math.sin(tilt), z: Math.sin(a) * Math.cos(tilt) };
        fx.spawn('over', { at: { x: at.x + d.x * r, y: at.y + d.z * r }, h: chest + d.y * r, vx: (-d.x * r) / life, vy: (-d.z * r) / life, vh: (-d.y * r) / life, life, size: rand(14, 24), endSize: 0.3, color: RITE_CYAN, endColor: 0xffffff, shape: Shape.Mote, rise: 0.3 });
      });
      return;
    }
    if (!c.burst) {
      c.burst = true;
      fx.flash(at, chest, 420, RITE_CYAN, 0.28);
      fx.flash(at, chest, 170, 0xffffff, 0.16);
      fx.shock(at, chest, 30, 180, RITE_CYAN, 0.26, 0, 0.6);
      fx.groundRing(at, 40, 200, RITE_CYAN, 0.32, 0, 0.6);
      fx.sparks(at, chest, 22, 0xffffff, RITE_CYAN, 520, { size: 20, life: 0.45 });
      for (let i = 0; i < 5; i++) this.crack(heart, rand(130, 210), true);
    }
    // Tongues of energy bursting out of him in every direction, white at the root.
    emit('ray', 95, () => {
      const a = Math.random() * Math.PI * 2;
      const tilt = rand(-0.75, 1.15);
      const len = rand(60, 150);
      const w = rand(12, 26);
      const dx = Math.cos(a) * Math.cos(tilt);
      const dy = Math.sin(tilt);
      const dz = Math.sin(a) * Math.cos(tilt);
      fx.lines.add({
        life: rand(0.13, 0.24),
        rise: 0.2,
        width: (u) => w * (1 - u) * (0.5 + 0.5 * Math.min(1, u * 5)),
        color: RITE_LIGHT,
        endColor: RITE_BLUE,
        profile: (u) => Math.pow(1 - u, 0.6),
        path: (u, t, o) => {
          const d = 8 + len * (0.35 + 0.65 * easeOut(t)) * u + 25 * t;
          o.set(heart.x + dx * d, heart.y + dy * d, heart.z + dz * d);
        },
      });
    });
    emit('bolt', 9, () => this.crack(heart, rand(90, 170), Math.random() < 0.5));
    // Wisps of violet energy crawling out over the ground.
    emit('wisp', 15, () => {
      const a = Math.random() * Math.PI * 2;
      const v = rand(150, 280);
      fx.spawn('glow', { at: { x: at.x + Math.cos(a) * 30, y: at.y + Math.sin(a) * 30 }, h: 10, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vh: 0, life: rand(0.6, 1), size: rand(50, 85), endSize: 1.3, color: RITE_BLUE, endColor: RITE_VIOLET, alpha: 0.5, shape: Shape.Wisp, drag: 1.4, spin: rand(-2, 2), rise: 0.25 });
    });
    emit('mote', 26, () => {
      const a = Math.random() * Math.PI * 2;
      const r = rand(20, 110);
      fx.spawn('glow', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: lift + rand(5, 60), vh: rand(90, 240), life: rand(0.35, 0.7), size: rand(10, 18), endSize: 0.2, color: 0xffffff, endColor: RITE_CYAN, shape: Shape.Mote });
    });
  }

  /** A crack of lightning from a point: into the air, or down to the ground. */
  private crack(from: P3, len: number, ground: boolean): void {
    const a = Math.random() * Math.PI * 2;
    const tilt = rand(-0.1, 0.9);
    const to = ground
      ? { x: from.x + Math.cos(a) * len, y: 4, z: from.z + Math.sin(a) * len }
      : { x: from.x + Math.cos(a) * Math.cos(tilt) * len, y: from.y + Math.sin(tilt) * len, z: from.z + Math.sin(a) * Math.cos(tilt) * len };
    this.fx.lightning(from, to, { life: 0.14, width: 7, amp: 18, flicker: 0.035, endColor: RITE_CYAN });
  }

  /** A shot leaves him: a flash in his chest and a kick of energy up along its path. */
  riteLaunch(at: Vec, h: number, dir: Vec): void {
    const fx = this.fx;
    fx.flash(at, h, 380, RITE_CYAN, 0.22);
    fx.flash(at, h, 170, 0xffffff, 0.14);
    fx.groundGlow(at, 210, RITE_CYAN, 0.35, 0.6);
    for (let i = 0; i < 16; i++) {
      const v = rand(300, 800);
      const side = rand(-140, 140);
      fx.spawn('over', { at, h, vx: dir.x * v * 0.3 - dir.y * side, vy: dir.y * v * 0.3 + dir.x * side, vh: v, life: rand(0.2, 0.4), size: rand(14, 26), endSize: 0.2, color: 0xffffff, endColor: RITE_CYAN, shape: i % 3 ? Shape.Mote : Shape.Star, drag: 4 });
    }
    for (let i = 0; i < 3; i++) this.crack(p3(at, h), rand(90, 150), i === 0);
  }

  /** Every shot in the air this frame. Each flies from its caster and lands with its zone. */
  shots(list: readonly RiteShotFx[], dt: number): void {
    const fx = this.fx;
    for (const z of list) {
      let s = this.shotRigs.get(z.id);
      if (!s) {
        s = this.launch(z);
        this.shotRigs.set(z.id, s);
      }
      s.seen = true;
      s.age += dt;
      if (Math.abs(s.age - z.k * z.total) > 0.07) s.age = z.k * z.total;
    }
    const at: P3 = { x: 0, y: 0, z: 0 };
    for (const [id, s] of this.shotRigs) {
      if (!s.seen) {
        // Landed: the trail runs out on its own (its ribbons keep reading the clock).
        fx.dropGroup(s.root);
        this.shotRigs.delete(id);
        s.age = Math.max(s.age, s.total);
        continue;
      }
      s.seen = false;
      const k = clamp01(s.age / s.total);
      arcAt(s, k, at);
      const flick = 0.85 + 0.3 * Math.random();
      for (const sprite of [s.halo, s.core, s.star]) sprite.position.set(at.x, at.y, at.z);
      s.halo.scale.setScalar(300 * flick);
      s.core.scale.setScalar(120 * flick);
      s.star.scale.setScalar(330 * (0.6 + 0.6 * Math.random()));
      s.star.material.rotation = fx.time * 7;
      // It lights the ground before it lands.
      const near = clamp01((k - 0.68) / 0.32);
      s.ground.scale.set(560 * (0.6 + 0.4 * near), 1, 560 * (0.6 + 0.4 * near));
      (s.ground.material as MeshBasicMaterial).opacity = 0.75 * near * near;
      // Torn energy left hanging along its path.
      s.acc += 165 * dt;
      const step = (dt / s.total) * 0.98;
      while (s.acc >= 1) {
        s.acc -= 1;
        const back = Math.max(0, k - Math.random() * step);
        arcAt(s, back, at);
        const hot = Math.random() < 0.12;
        fx.spawn('glow', {
          at: { x: at.x + rand(-20, 20), y: at.z + rand(-20, 20) },
          h: at.y + rand(-20, 20),
          vx: rand(-60, 60),
          vy: rand(-60, 60),
          vh: rand(-60, 60),
          life: rand(0.26, 0.46),
          size: hot ? rand(60, 90) : rand(80, 150),
          endSize: 0.6,
          color: hot ? RITE_LIGHT : RITE_CYAN,
          endColor: RITE_BLUE,
          alpha: 0.8,
          shape: hot ? Shape.Glow : Shape.Wisp,
          spin: rand(-5, 5),
          rise: 0.05,
        });
      }
      s.zaps += 26 * dt;
      while (s.zaps >= 1) {
        s.zaps -= 1;
        arcAt(s, k, at);
        this.crack({ ...at }, rand(70, 140), false);
      }
    }
  }

  private launch(z: RiteShotFx): ShotRig {
    const fx = this.fx;
    const root = new Group();
    const halo = this.sprite('glow', RITE_CYAN, 8);
    const star = this.sprite('star', RITE_LIGHT, 9);
    const core = this.sprite('glow', 0xffffff, 9);
    const ground = new Mesh(fx.plane, fx.flatMat(fx.tex.glow, RITE_CYAN));
    ground.position.set(z.pos.x, 5, z.pos.y);
    ground.renderOrder = 3;
    root.add(halo, star, core, ground);
    fx.root.add(root);
    const s: ShotRig = { from: p3(z.from, z.h), to: p3(z.pos, 40), total: z.total, age: z.k * z.total, root, halo, core, star, ground, acc: 0, zaps: 0, seen: true };
    // The stream behind it: jagged strands that stay where they were drawn and tear apart.
    // It keeps its own clock from here on, so it goes on running out after the shot lands.
    const start = s.age;
    const life = Math.max(0.05, s.total + TRAIL - start);
    const seed = Math.random() * 100;
    const p: P3 = { x: 0, y: 0, z: 0 };
    const strand = (width: number, color: number, end: number, alpha: number, wild: number, n: number) => {
      const across = { x: -(z.pos.y - z.from.y), z: z.pos.x - z.from.x };
      const l = Math.hypot(across.x, across.z) || 1;
      const span = (u: number, t: number) => {
        const age = start + t * life;
        const head = Math.min(1, age / s.total);
        const tail = Math.max(0, (age - TRAIL) / s.total);
        return tail + (head - tail) * u;
      };
      fx.lines.add({
        life,
        rise: 0.01,
        hold: 1,
        alpha,
        color,
        endColor: end,
        width: (u, t) => width * (0.25 + 0.75 * u) * (0.75 + 0.45 * jag(span(u, t) * 26, seed + n + 5)),
        profile: (u) => Math.pow(u, 0.75),
        path: (u, t, out) => {
          const at = span(u, t);
          arcAt(s, at, p);
          const loose = wild * (1.15 - u) * Math.min(1, at * 6);
          const j = jag(at * 22 + n * 7, seed + n) * loose;
          const j2 = jag(at * 19 + n * 3, seed + n + 40) * loose;
          out.set(p.x + (across.x / l) * j, p.y + j2, p.z + (across.z / l) * j);
        },
      });
    };
    strand(130, RITE_BLUE, RITE_BLUE, 0.8, 26, 0);
    strand(72, RITE_CYAN, RITE_CYAN, 0.75, 40, 1);
    strand(44, RITE_CYAN, RITE_CYAN, 0.8, 70, 2);
    strand(26, 0xffffff, RITE_LIGHT, 1, 20, 3);
    return s;
  }

  /**
   * A shot lands: a white flash that fills the circle, a violet shell and a ring snapping to
   * its edge, lightning, a needle of light left standing, and a dark smoking scorch. All of
   * the blast stays inside `radius`, which is exactly where it hits.
   */
  riteBurst(at: Vec, radius: number): void {
    const fx = this.fx;
    fx.groundGlow(at, radius * 1.15, RITE_DARK, 1.25, 0.75, NormalBlending);
    fx.flash(at, 45, radius * 3, RITE_CYAN, 0.28);
    fx.flash(at, 45, radius * 2.3, 0xffffff, 0.24);
    fx.groundGlow(at, radius * 1.05, RITE_CYAN, 0.42, 0.9);
    fx.groundGlow(at, radius * 1.1, 0xffffff, 0.26, 1);
    // The shell swells to the edge, then a clean ring closes on it.
    fx.groundRing(at, radius * 0.6, radius * 1.12, RITE_VIOLET, 0.5, 0.07, 1);
    fx.groundRing(at, radius * 0.7, radius * 1.12, RITE_VIOLET, 0.42, 0.1, 1);
    fx.groundRing(at, radius * 0.4, radius * 1.02, RITE_LIGHT, 0.5, 0.12, 0.9);
    this.dome(at, radius);
    this.needle(at);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand(-0.25, 0.25);
      const r = radius * rand(0.75, 1.02);
      fx.lightning(p3(at, 30), p3({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, rand(4, 50)), { life: rand(0.2, 0.34), width: 9, amp: 26, flicker: 0.04, delay: rand(0, 0.08), endColor: RITE_CYAN, over: i % 3 === 0 });
    }
    // Lightning still crawling over the scorch.
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = a + rand(0.6, 1.4);
      const r = radius * rand(0.25, 0.65);
      fx.lightning(p3({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, 8), p3({ x: at.x + Math.cos(b) * r, y: at.y + Math.sin(b) * r }, 8), { life: 0.16, width: 5, amp: 16, flicker: 0.04, delay: 0.25 + i * 0.07, endColor: RITE_VIOLET });
    }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius * 0.8;
      fx.spawn('over', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: rand(5, 40), vh: rand(300, 800), life: rand(0.3, 0.6), size: rand(12, 24), endSize: 0.2, color: 0xffffff, endColor: i % 3 ? RITE_CYAN : RITE_VIOLET, shape: i % 4 ? Shape.Mote : Shape.Star, drag: 2.5 });
    }
    for (let i = 0; i < 11; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * rand(0.1, 0.55);
      const spot = { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r };
      fx.spawn('smoke', { at: spot, h: 14, vx: Math.cos(a) * 60, vy: Math.sin(a) * 60, vh: rand(15, 50), life: rand(0.6, 1), size: rand(80, 130), endSize: 1.4, color: 0x2a1c52, alpha: 0.42, shape: Shape.Puff, drag: 2, rise: 0.2 });
      fx.spawn('glow', { at: spot, h: 16, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80, vh: rand(10, 40), life: rand(0.4, 0.75), size: rand(80, 130), endSize: 1.1, color: RITE_CYAN, endColor: RITE_VIOLET, alpha: 0.6, shape: Shape.Wisp, spin: rand(-2, 2), drag: 2, rise: 0.15 });
    }
  }

  /** The shell of the blast: a skirt of light standing on its edge, seen for a moment. */
  private dome(at: Vec, radius: number): void {
    const fx = this.fx;
    for (const [color, height, delay, k] of [[RITE_VIOLET, 130, 0.06, 1], [RITE_CYAN, 70, 0.1, 0.8]] as const) {
      const mat = fx.flatMat(fx.tex.column, color, AdditiveBlending);
      const m = new Mesh(this.shell, mat);
      m.position.set(at.x, 2, at.y);
      m.renderOrder = 7;
      fx.add(m, 0.34, (t) => {
        const r = radius * k * (0.7 + 0.3 * easeOut(Math.min(1, t * 2)));
        m.scale.set(r, height * (1 - 0.6 * t), r);
        mat.opacity = 0.6 * Math.pow(1 - t, 1.4);
      }, () => mat.dispose(), delay);
    }
  }

  /** The needle of light the shot leaves standing where it struck. */
  private needle(at: Vec): void {
    for (const [w, color, end] of [[46, RITE_BLUE, RITE_VIOLET], [17, 0xffffff, RITE_LIGHT]] as const) {
      this.fx.linesOver.add({
        life: 0.55,
        rise: 0.03,
        hold: 0.3,
        color,
        endColor: end,
        width: (u, t) => w * (1 - 0.8 * u) * Math.pow(1 - t, 1.2),
        profile: (u) => 1 - u,
        path: (u, _t, out) => out.set(at.x, 6 + 760 * u, at.y),
      });
    }
  }

  // ---------------------------------------------------------------- frame

  /** Ends the frame: moves the bows on and drops whatever its unit no longer has. */
  step(dt: number): void {
    for (const [id, b] of this.bows) this.stepBow(id, b, dt);
    for (const [id, c] of this.channels) {
      if (c.seen && (c.on || c.power > 0.02)) {
        c.seen = false;
        continue;
      }
      for (const s of c.shards) s.mesh.removeFromParent(); // their materials are shared
      this.fx.dropGroup(c.root);
      this.channels.delete(id);
    }
  }
}
