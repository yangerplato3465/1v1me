import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  OctahedronGeometry,
  Quaternion,
  SRGBColorSpace,
  Sprite,
  Vector3,
  type Texture,
} from 'three';
import type { Vec } from '../../sim/math';
import { Shape, clamp01, easeOut, rand, type Vfx } from './vfx';

/**
 * Final Gale, the swordsman's ultimate, staged after League's Last Breath with our own shapes:
 * he bursts out of the wind behind his target, both hang in the air while he cuts three times,
 * the blade goes up, and they come down together in a ring of wind and cracked ground.
 *
 * Each one runs on a single clock, started by its event. His pose, how high both of them are,
 * the cuts and the slam all read that clock, so they can't drift apart.
 */

const WHITE = 0xffffff;
const TEAL = 0x35d6dc;
const TEAL_LIGHT = 0xb9fbff;
const BLUE = 0x4f9dff;
const DEEP = 0x1f6fb8;
const CRIMSON = 0xc4161f;
const INK = 0x07090d;

/** When the three cuts connect, as fractions of the hold: the Ult clip's frames 9, 23 and 37 of 60. */
const CUTS = [9 / 60, 23 / 60, 37 / 60] as const;
/** The blade goes up and the wind gathers; he drops; he lands; the target hits the ground at 1. */
const RAISE_AT = 0.66;
const DROP_AT = 0.85;
const LAND_AT = 55 / 60;
const FALL_AT = 0.9;
/** How high they hang, in world units. */
const HANG = 135;
/** Seconds the target takes to get upright again, and he to stand up. */
const SETTLE = 0.3;
const RECOVER = 0.8;
/** Seconds to fall when it is broken off. */
const DROP = 0.25;

/**
 * The sword's path for each cut in his own axes (forward, to his right, up): where it starts,
 * passes and ends, and how the wound across the target leans on screen.
 */
const SWINGS: readonly { a: [number, number, number]; b: [number, number, number]; c: [number, number, number]; lean: number }[] = [
  { a: [-0.1, 0.55, 0.95], b: [1.05, 0.12, 0.25], c: [0.35, -0.85, -0.45], lean: 0.5 },
  { a: [0.1, -1, 0.1], b: [1.25, 0, 0.02], c: [-0.05, 1, 0.16], lean: -0.35 },
  { a: [-0.05, 0.75, -0.55], b: [1.1, 0.15, 0.05], c: [0.1, -0.3, 1.1], lean: 0.05 },
];

export interface GalePose {
  /** Fraction of the hold, then 1 and up while he gets back on his feet (1 + seconds). */
  k: number;
  lift: number;
}

interface Gale {
  caster: number;
  victim: number;
  /** Where they are, and the direction from him to his target. */
  at: Vec;
  foe: Vec;
  dir: Vec;
  h: number;
  foeH: number;
  seconds: number;
  age: number;
  /** Seconds of the hold left by the game's own count, which the clock is steered to end with. */
  left: number;
  /** The target's height when he struck, and both heights when it was broken off. */
  lift0: number;
  broken: { age: number; caster: number; victim: number } | null;
  cuts: number;
  raised: boolean;
  landed: boolean;
  slammed: boolean;
  /** Down, and no longer airborne: whatever lifts the target next is something else. */
  freed: boolean;
  /** Which way each cut has knocked the target round. */
  turn: number;
  acc: number;
  sword: Sprite;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A wound of ink: a black lens with a torn crimson edge. */
function makeWound(): Texture {
  return canvasTexture(128, 384, (g) => {
    const lens = (half: number, length: number, rough: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      for (const side of [1, -1]) {
        for (let i = 0; i <= 40; i++) {
          const v = side > 0 ? i / 40 : 1 - i / 40;
          const w = half * Math.pow(Math.sin(Math.PI * v), 1.35);
          const x = 64 + side * (w + (i % 40 ? Math.random() * rough * Math.sin(Math.PI * v) : 0));
          g.lineTo(x, 192 + (v - 0.5) * length);
        }
      }
      g.fill();
    };
    g.shadowColor = '#e01016';
    g.shadowBlur = 10;
    lens(25, 372, 15, '#c4121a');
    g.shadowBlur = 0;
    lens(22, 356, 8, '#6a070d');
    lens(19, 336, 5, '#040305');
    // Scratches along it, where the edge tore.
    for (let i = 0; i < 26; i++) {
      const v = 0.14 + Math.random() * 0.72;
      const x = 64 + (Math.random() < 0.5 ? 1 : -1) * 27 * Math.pow(Math.sin(Math.PI * v), 1.35) * (0.7 + Math.random() * 0.55);
      g.strokeStyle = i % 3 ? '#c4121a' : '#12060a';
      g.lineWidth = 0.8 + Math.random() * 2;
      g.beginPath();
      g.moveTo(x, v * 384);
      g.lineTo(x + (Math.random() - 0.5) * 7, v * 384 + 14 + Math.random() * 40);
      g.stroke();
    }
  });
}

/** Rings of ink left by a dry brush, thick and broken, one inside the other. */
function makeInkRings(): Texture {
  return canvasTexture(512, 512, (g) => {
    g.lineCap = 'round';
    for (const [r, width, count] of [[240, 5, 18], [212, 17, 58], [172, 6, 20], [142, 12, 34], [100, 5, 14]] as const) {
      for (let i = 0; i < count; i++) {
        const from = Math.random() * Math.PI * 2;
        const arc = 0.5 + Math.random() * 2.2;
        g.strokeStyle = `rgba(5,8,11,${(0.35 + Math.random() * 0.6).toFixed(2)})`;
        g.lineWidth = 0.8 + Math.random() * 3.6;
        g.beginPath();
        g.arc(256 + (Math.random() - 0.5) * 3, 256 + (Math.random() - 0.5) * 3, r + (Math.random() - 0.5) * width * 1.6, from, from + arc);
        g.stroke();
      }
    }
  });
}

/** Ground struck bare: a pale floor broken by cracks running out from the middle. */
function makeCrater(): Texture {
  return canvasTexture(512, 512, (g) => {
    const floor = g.createRadialGradient(256, 256, 0, 256, 256, 190);
    floor.addColorStop(0, 'rgba(226,208,178,0.95)');
    floor.addColorStop(0.55, 'rgba(196,174,142,0.8)');
    floor.addColorStop(0.85, 'rgba(150,130,104,0.35)');
    floor.addColorStop(1, 'rgba(120,104,84,0)');
    g.fillStyle = floor;
    g.fillRect(0, 0, 512, 512);
    g.lineJoin = 'round';
    const crack = (x: number, y: number, a: number, length: number, w: number, depth: number) => {
      const steps = 9;
      for (let i = 0; i < steps; i++) {
        const nx = x + Math.cos(a) * (length / steps);
        const ny = y + Math.sin(a) * (length / steps);
        g.strokeStyle = `rgba(38,28,20,${(0.85 * (1 - i / (steps * 1.25))).toFixed(2)})`;
        g.lineWidth = Math.max(0.7, w * (1 - i / steps));
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
        x = nx;
        y = ny;
        a += (Math.random() - 0.5) * 0.75;
        if (depth < 2 && Math.random() < 0.3) crack(x, y, a + (Math.random() < 0.5 ? 0.7 : -0.7), length * 0.45, w * 0.55, depth + 1);
      }
    };
    for (let i = 0; i < 11; i++) crack(256, 256, (i / 11) * Math.PI * 2 + Math.random() * 0.4, 130 + Math.random() * 95, 6.5, 0);
  });
}

/** The front of a gust seen from above: a hard bright edge, thinning inward, brushed along its length. */
function makeWave(): Texture {
  return canvasTexture(512, 512, (g) => {
    const body = g.createRadialGradient(256, 256, 110, 256, 256, 250);
    body.addColorStop(0, 'rgba(255,255,255,0)');
    body.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    body.addColorStop(0.82, 'rgba(255,255,255,0.6)');
    body.addColorStop(0.95, 'rgba(255,255,255,1)');
    body.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = body;
    g.fillRect(0, 0, 512, 512);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 95; i++) {
      const from = Math.random() * Math.PI * 2;
      g.strokeStyle = `rgba(0,0,0,${(0.2 + Math.random() * 0.55).toFixed(2)})`;
      g.lineWidth = 1 + Math.random() * 6;
      g.beginPath();
      g.arc(256, 256, 120 + Math.random() * 116, from, from + 0.3 + Math.random() * 1.1);
      g.stroke();
    }
  });
}

/** Long loose strands hanging from the sky, dark, thinning out at both ends. */
function makeStrands(): Texture {
  return canvasTexture(128, 512, (g) => {
    for (let i = 0; i < 34; i++) {
      const x = 18 + Math.random() * 92;
      const top = Math.random() * 120;
      const bottom = 360 + Math.random() * 140;
      const lean = (Math.random() - 0.5) * 26;
      const fade = g.createLinearGradient(0, top, 0, bottom);
      const ink = i % 4 ? '9,14,18' : '60,190,190';
      fade.addColorStop(0, `rgba(${ink},0)`);
      fade.addColorStop(0.4, `rgba(${ink},0.9)`);
      fade.addColorStop(1, `rgba(${ink},0)`);
      g.strokeStyle = fade;
      g.lineWidth = 1 + Math.random() * 4.6;
      g.beginPath();
      g.moveTo(x, top);
      g.quadraticCurveTo(x + lean, (top + bottom) / 2, 64 + (x - 64) * 0.7, bottom);
      g.stroke();
    }
  });
}

/** Strips along a sword's sweep, and points across it. */
const SEGMENTS = 36;
const ROWS = 4;
const UP = new Vector3(0, 1, 0);
const ALONG = new Vector3(1, 0, 0);

export class GaleFx {
  private readonly gales = new Map<number, Gale>();
  private readonly wound = makeWound();
  private readonly ink = makeInkRings();
  private readonly crater = makeCrater();
  private readonly wave = makeWave();
  private readonly strands = makeStrands();
  private readonly shell = new CylinderGeometry(1, 0.86, 1, 72, 1, true).translate(0, 0.5, 0);
  private readonly sliver = new OctahedronGeometry(1);
  private readonly sliverMat = new MeshBasicMaterial({ color: WHITE, toneMapped: false });

  /** Told of each cut as it connects, with the target's id. */
  onCut: ((victim: number) => void) | null = null;
  /** The target hits the ground here. */
  onSlam: ((pos: Vec) => void) | null = null;

  constructor(private readonly fx: Vfx) {}

  /** One of everything it draws with a shader or texture of its own, to draw once before the first is cast. */
  warmUp(): Group {
    const root = new Group();
    const slivers = new InstancedMesh(this.sliver, this.sliverMat, 1);
    slivers.setColorAt(0, new Color(WHITE));
    root.add(slivers, new Mesh(this.sheet(SWINGS[0], 10, 5), this.sheetMat()));
    for (const map of [this.wound, this.strands]) root.add(new Sprite(this.fx.spriteMat(map, WHITE, false, NormalBlending)));
    for (const map of [this.ink, this.crater, this.wave]) root.add(new Mesh(this.fx.plane, this.fx.flatMat(map, WHITE, NormalBlending)));
    return root;
  }

  /** He strikes: out of `from` in a streak of wind, and into the air behind the target. */
  start(caster: number, victim: number, from: Vec, to: Vec, foe: Vec, h: number, foeH: number, foeLift: number, seconds: number): void {
    const fx = this.fx;
    const d = Math.hypot(foe.x - to.x, foe.y - to.y) || 1;
    const dir = { x: (foe.x - to.x) / d, y: (foe.y - to.y) / d };
    this.drop(caster);
    const sword = new Sprite(fx.spriteMat(fx.tex.star, BLUE, false));
    sword.renderOrder = 8;
    sword.visible = false;
    fx.root.add(sword);
    this.gales.set(caster, { caster, victim, at: to, foe, dir, h, foeH, seconds, age: 0, left: seconds, lift0: foeLift, broken: null, cuts: 0, raised: false, landed: false, slammed: false, freed: false, turn: 0, acc: 0, sword });

    // The way he came: strands of wind drawn from where he stood up into the air by the target.
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    for (let i = 0; i < 9; i++) {
      const side = rand(-42, 42);
      const low = rand(20, h * 0.95);
      const w = i < 2 ? 34 : rand(5, 12);
      fx.lines.add({
        life: rand(0.26, 0.42),
        rise: 0.03,
        width: (u) => w * Math.sin(Math.PI * Math.min(1, 0.1 + 0.9 * u)),
        color: i < 2 ? TEAL_LIGHT : WHITE,
        endColor: i < 2 ? TEAL : BLUE,
        alpha: i < 2 ? 0.55 : 0.9,
        profile: 'head',
        path: (u, t, out) => {
          const k = clamp01(easeOut(clamp01(t * 3.2)) * (0.25 + 0.75 * u) + 0.75 * u * clamp01(t * 1.4));
          const s = side * (1 - k * 0.7);
          const len = Math.hypot(dx, dy) || 1;
          out.set(from.x + dx * k - (dy / len) * s, low + HANG * k * k, from.y + dy * k + (dx / len) * s);
        },
      });
    }
    fx.gust(from, h);
    this.puffs(from, 6, 0x9fb0b8, 0.35, 180);
    // A smudge of dark air where he comes out, and a pop of light.
    const mid = HANG * 0.7 + h * 0.5;
    for (let i = 0; i < 7; i++) fx.spawn('smoke', { at: { x: to.x - dir.x * rand(0, 60) + rand(-40, 40), y: to.y - dir.y * rand(0, 60) + rand(-40, 40) }, h: mid + rand(-40, 60), vx: -dir.x * 60, vy: -dir.y * 60, vh: 30, life: rand(0.5, 0.8), size: rand(90, 140), endSize: 1.5, color: 0x10161c, alpha: 0.4, shape: Shape.Puff, drag: 2, rise: 0.12 });
    fx.flash(to, mid, 230, TEAL, 0.22);
    fx.shock(to, mid, 20, 130, TEAL_LIGHT, 0.28, 0, 0.7);
  }

  /** Whether someone is being held up by one of these, or was until a moment ago. */
  private of(id: number): Gale | undefined {
    const own = this.gales.get(id);
    if (own) return own;
    for (const g of this.gales.values()) if (g.victim === id) return g;
    return undefined;
  }

  /** The caster's place in the performance, or null if this unit isn't performing one. */
  pose(id: number): GalePose | null {
    const g = this.gales.get(id);
    if (!g || g.broken) return null;
    const k = g.age / g.seconds;
    return { k: k < 1 ? k : 1 + (g.age - g.seconds), lift: this.casterLift(g) };
  }

  /** How high a unit hangs because of one of these; null when it has nothing to do with any. */
  lift(id: number): number | null {
    const g = this.of(id);
    if (!g || (g.caster !== id && g.freed)) return null;
    return g.caster === id ? this.casterLift(g) : this.victimLift(g);
  }

  private casterLift(g: Gale): number {
    if (g.broken) return g.broken.caster * (1 - Math.pow(clamp01((g.age - g.broken.age) / DROP), 2));
    const k = g.age / g.seconds;
    if (k >= LAND_AT) return 0;
    const up = HANG * (0.55 + 0.45 * easeOut(clamp01(k / 0.09))) + 30 * easeOut(clamp01((k - RAISE_AT) / 0.16));
    const hover = 5 * Math.sin(g.age * 5);
    return (up + hover) * (1 - Math.pow(clamp01((k - DROP_AT) / (LAND_AT - DROP_AT)), 1.8));
  }

  private victimLift(g: Gale): number {
    if (g.broken) return g.broken.victim * (1 - Math.pow(clamp01((g.age - g.broken.age) / DROP), 2));
    const k = g.age / g.seconds;
    if (k >= 1) return 0;
    let up = g.lift0 + (HANG + 12 - g.lift0) * easeOut(clamp01(k / 0.12)) + 34 * easeOut(clamp01((k - RAISE_AT) / 0.2));
    // Every cut knocks it up a little; it sinks back.
    for (const at of CUTS) if (k > at) up += 20 * Math.exp(-(k - at) * g.seconds * 7) * clamp01(((k - at) * g.seconds) / 0.03);
    return (up + 6 * Math.sin(g.age * 4.3 + 1)) * (1 - Math.pow(clamp01((k - FALL_AT) / (1 - FALL_AT)), 1.8));
  }

  /** How the target hangs: tipped back away from him and knocked round by each cut. Null when upright. */
  slump(id: number, out: Quaternion): boolean {
    const g = this.of(id);
    if (!g || g.caster === id) return false;
    const k = g.age / g.seconds;
    let tip = 0.42 * easeOut(clamp01(k / 0.15));
    for (const at of CUTS) if (k > at) tip += 0.4 * Math.exp(-(k - at) * g.seconds * 6);
    tip += 0.45 * clamp01((k - FALL_AT) / (1 - FALL_AT));
    let left = 1;
    if (k > 1) left = 1 - easeOut(clamp01((g.age - g.seconds) / SETTLE));
    if (g.broken) left = 1 - clamp01((g.age - g.broken.age) / DROP);
    // Tipping back: about the level axis square to the line between them.
    out.setFromAxisAngle(new Vector3(g.dir.y, 0, -g.dir.x), tip * left);
    out.multiply(new Quaternion().setFromAxisAngle(UP, g.turn * left));
    return left > 0;
  }

  /**
   * Keeps one going: where both are now, whether it still holds, whether the target is still
   * airborne, and how many seconds the game says are left. Call every frame for each of
   * `running()` before the units are drawn.
   */
  track(caster: number, at: Vec, foe: Vec, holds: boolean, airborne: boolean, left: number): void {
    const g = this.gales.get(caster);
    if (!g) return;
    g.at = at;
    g.foe = foe;
    g.left = left;
    if (g.slammed && !airborne) g.freed = true;
    if (!holds && !g.broken && g.age < g.seconds) {
      g.broken = { age: g.age, caster: this.casterLift(g), victim: this.victimLift(g) };
      g.sword.visible = false;
    }
  }

  /** Every one in progress: who is doing it to whom, and how many seconds of the hold are left. */
  running(): { caster: number; victim: number; left: number }[] {
    return [...this.gales.values()].map((g) => ({ caster: g.caster, victim: g.victim, left: g.seconds - g.age }));
  }

  /** Cut `i` connects. */
  private strike(g: Gale, i: number): void {
    const fx = this.fx;
    const swing = SWINGS[i];
    const lift = this.victimLift(g);
    const chest = lift + g.foeH * 0.55;
    const flip = i % 2 ? -1 : 1;
    g.turn += flip * rand(0.5, 0.9);
    this.onCut?.(g.victim);

    // The sword's sweep: a sheet of light between its tip and halfway up the blade.
    const mat = this.sheetMat();
    const sheet = new Mesh(this.sheet(swing, 185, 112), mat);
    sheet.position.set(g.at.x, this.casterLift(g) + g.h * 0.58, g.at.y);
    sheet.rotation.y = -Math.atan2(g.dir.y, g.dir.x);
    sheet.renderOrder = 7;
    const color = sheet.geometry.getAttribute('color') as BufferAttribute;
    const full = Float32Array.from(color.array);
    fx.add(sheet, 0.32, (t) => {
      // Sweeps on with a soft head, then lets go from the back.
      const head = 1.25 * easeOut(clamp01(t / 0.34));
      const tail = 1.3 * Math.pow(clamp01((t - 0.1) / 0.9), 1.4) - 0.3;
      for (let i = 0; i < color.count; i++) {
        const u = Math.floor(i / ROWS) / SEGMENTS;
        color.setW(i, full[i * 4 + 3] * clamp01((head - u) / 0.22) * clamp01((u - tail) / 0.3));
      }
      color.needsUpdate = true;
      mat.opacity = 1 - Math.pow(t, 3);
      sheet.scale.setScalar(1 + 0.08 * t);
    }, () => {
      sheet.geometry.dispose();
      mat.dispose();
    });

    // The wound: black, torn red at the edges, snapping open and stretching away to nothing.
    const wmat = fx.spriteMat(this.wound, WHITE, false, NormalBlending);
    const wound = new Sprite(wmat);
    wound.position.set(g.foe.x, chest, g.foe.y);
    wound.renderOrder = 9;
    wmat.rotation = swing.lean + rand(-0.12, 0.12);
    fx.add(wound, 0.34, (t) => {
      const open = t < 0.25 ? easeOut(t / 0.25) : Math.pow(1 - (t - 0.25) / 0.75, 1.4);
      wound.scale.set(92 * open, 180 + 130 * t, 1);
      wmat.opacity = Math.min(1, (1 - t) * 4);
    }, () => wmat.dispose());

    const star = fx.spriteMat(fx.tex.star, TEAL_LIGHT, false);
    const glint = new Sprite(star);
    glint.position.set(g.foe.x, chest + 12, g.foe.y);
    glint.renderOrder = 8;
    star.rotation = rand(0, 1.5);
    fx.add(glint, 0.2, (t) => {
      glint.scale.setScalar(290 * (0.5 + 0.5 * easeOut(Math.min(1, t * 3))));
      star.opacity = Math.pow(1 - t, 1.5);
    }, () => star.dispose());
    fx.flash({ x: g.foe.x, y: g.foe.y }, chest, 190, TEAL, 0.2);
    fx.flash({ x: g.foe.x, y: g.foe.y }, chest, 90, WHITE, 0.07);

    // Slivers of red and ink thrown the way the blade went.
    const [f, s, u] = [swing.c[0] - swing.a[0] * 0.4 + 0.5, swing.c[1] - swing.a[1] * 0.4, swing.c[2] - swing.a[2] * 0.4];
    const way = new Vector3(g.dir.x * f - g.dir.y * s, u, g.dir.y * f + g.dir.x * s).normalize();
    this.slivers(new Vector3(g.foe.x, chest, g.foe.y), way, 30);
    fx.sparks(g.foe, chest, 9, WHITE, TEAL, 420, { size: 18, life: 0.3 });
  }

  /** A sheet swept by the sword: curved through its three points, bright at the tip's edge. */
  private sheet(swing: (typeof SWINGS)[number], outer: number, inner: number): BufferGeometry {
    const n = SEGMENTS + 1;
    const rows = ROWS;
    const pos = new Float32Array(n * rows * 3);
    const col = new Float32Array(n * rows * 4);
    const v = new Vector3();
    const edge = new Color(WHITE);
    const mid = new Color(TEAL);
    const deep = new Color(DEEP);
    for (let i = 0; i < n; i++) {
      const u = i / SEGMENTS;
      const q = 1 - u;
      v.set(0, 0, 0);
      for (const [w, p] of [[q * q, swing.a], [2 * u * q, swing.b], [u * u, swing.c]] as const) {
        v.x += w * p[0];
        v.z += w * p[1];
        v.y += w * p[2];
      }
      v.normalize();
      // Pointed at both ends, widest just past the middle.
      const fat = Math.pow(Math.sin(Math.PI * Math.pow(u, 1.15)), 1.1);
      const in1 = outer - (outer - inner) * fat;
      for (const [row, r, c, a] of [[0, outer, edge, 0.9], [1, outer - 4 * fat, edge, 0.95], [2, outer - (outer - in1) * 0.24, mid, 0.7], [3, in1, deep, 0]] as const) {
        const at = i * rows + row;
        pos.set([v.x * r, v.y * r, v.z * r], at * 3);
        col.set([c.r, c.g, c.b, a * Math.min(1, fat * 2.5)], at * 4);
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      for (let r = 0; r < rows - 1; r++) {
        const a = i * rows + r;
        idx.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 4));
    g.setIndex(idx);
    return g;
  }

  private sheetMat(): MeshBasicMaterial {
    return new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: DoubleSide, toneMapped: false });
  }

  /** Thin splinters flying out from a point, long in the direction they fly. */
  private slivers(from: Vector3, way: Vector3, count: number, speed = 1): void {
    const mesh = new InstancedMesh(this.sliver, this.sliverMat, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    const tint = new Color();
    const bits = Array.from({ length: count }, (_, i) => {
      const v = way.clone().multiplyScalar(rand(150, 1050) * speed).add(new Vector3(rand(-200, 200), rand(-140, 240), rand(-200, 200)).multiplyScalar(speed));
      mesh.setColorAt(i, tint.setHex(i % 4 === 0 ? INK : i % 3 ? CRIMSON : 0x7d0b12));
      return { v, len: rand(16, 46), w: rand(2.4, 5.4), life: rand(0.55, 1) };
    });
    const m = new Matrix4();
    const p = new Vector3();
    const q = new Quaternion();
    const s = new Vector3();
    const d = new Vector3();
    const life = 0.6;
    this.fx.add(mesh, life, (t) => {
      const sec = t * life;
      bits.forEach((b, i) => {
        const k = clamp01(t / b.life);
        // Air drag, then gravity.
        const run = (1 - Math.exp(-5 * sec)) / 5;
        p.copy(from).addScaledVector(b.v, run);
        p.y -= 420 * sec * sec;
        d.copy(b.v).multiplyScalar(Math.exp(-5 * sec));
        d.y -= 840 * sec;
        q.setFromUnitVectors(ALONG, d.normalize());
        const size = 1 - k * k;
        s.set(b.len * size, b.w * size, b.w * size);
        mesh.setMatrixAt(i, m.compose(p, q, s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }, () => mesh.dispose());
  }

  private puffs(at: Vec, count: number, color: number, alpha: number, speed: number, r = 30): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.3, 0.3);
      const v = speed * rand(0.7, 1.2);
      this.fx.spawn('smoke', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: rand(10, 24), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vh: rand(10, 60), life: rand(0.5, 0.95), size: rand(60, 100), endSize: 1.7, color, alpha, shape: Shape.Puff, drag: 3, rise: 0.12 });
    }
  }

  /** The blade goes up: wind winds in round the two of them and climbs the sword. */
  private raise(g: Gale): void {
    const life = (DROP_AT - RAISE_AT + 0.04) * g.seconds;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const r0 = rand(150, 230);
      const w = rand(7, 15);
      this.fx.lines.add({
        life,
        delay: (i % 4) * 0.04,
        rise: 0.2,
        hold: 0.7,
        width: (u) => w * Math.sin(Math.PI * u),
        color: WHITE,
        endColor: i % 2 ? TEAL : BLUE,
        profile: 'head',
        path: (u, t, out) => {
          const k = t * 0.8 + 0.2 * u;
          const a = a0 + 5.4 * k + 1.1 * u;
          const r = r0 * (1 - 0.72 * k);
          const c = { x: (g.at.x + g.foe.x) / 2, y: (g.at.y + g.foe.y) / 2 };
          out.set(c.x + Math.cos(a) * r, 20 + (HANG + g.h * 1.5) * Math.pow(k, 1.3), c.y + Math.sin(a) * r);
        },
      });
    }
  }

  /** He drops out of the air onto one knee, driving the sword down. */
  private land(g: Gale): void {
    const fx = this.fx;
    const top = HANG + g.h * 1.25;
    const at = { ...g.at };
    const dir = g.dir;
    for (const [w, color, end, alpha] of [[70, TEAL, BLUE, 0.6], [26, WHITE, TEAL_LIGHT, 1]] as const) {
      fx.linesOver.add({
        life: 0.26,
        rise: 0.02,
        width: (u, t) => w * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * u)) * (1 - 0.7 * t),
        color,
        endColor: end,
        alpha,
        profile: 'head',
        path: (u, _t, out) => {
          const bow = Math.sin(Math.PI * u) * 95;
          out.set(at.x + dir.x * (10 + bow + 55 * u), top * (1 - u) + 12, at.y + dir.y * (10 + bow + 55 * u));
        },
      });
    }
    this.puffs(at, 7, 0xb9a88c, 0.4, 230, 25);
    fx.groundRing(at, 20, 120, TEAL_LIGHT, 0.25, 0, 0.7);
  }

  /** The target hits the ground: a burst of cold light, a wall of wind, ink rings and broken earth. */
  private slam(g: Gale): void {
    const fx = this.fx;
    const at = { x: g.foe.x, y: g.foe.y };
    this.onSlam?.(at);
    const R = 235;
    const flat = (map: Texture, color: number, blending: typeof NormalBlending | undefined, order: number, life: number, y: number, tick: (t: number, m: Mesh, mat: MeshBasicMaterial) => void, delay = 0) => {
      const mat = blending ? fx.flatMat(map, color, blending) : fx.flatMat(map, color);
      const m = new Mesh(fx.plane, mat);
      m.position.set(at.x, y, at.y);
      m.rotation.y = rand(0, 6.28);
      m.renderOrder = order;
      fx.add(m, life, (t) => tick(t, m, mat), () => mat.dispose(), delay);
    };
    const wide = (m: Mesh, r: number) => m.scale.set(2 * r, 1, 2 * r);
    flat(this.crater, WHITE, NormalBlending, 2, 2.2, 2.5, (t, m, mat) => {
      wide(m, 205 * (0.75 + 0.25 * easeOut(Math.min(1, t * 9))));
      mat.opacity = 0.85 * (1 - Math.pow(clamp01((t - 0.35) / 0.65), 1.3));
    });
    flat(this.ink, WHITE, NormalBlending, 4, 1.15, 5, (t, m, mat) => {
      wide(m, R * (0.3 + 0.7 * easeOut(Math.min(1, t * 4.5)) + 0.08 * t));
      m.rotation.y += 0.004;
      mat.opacity = 1 - Math.pow(clamp01((t - 0.3) / 0.7), 1.2);
    }, 0.04);
    // The gust: a thick teal front on the ground with a low wall of air standing on its edge.
    flat(this.wave, TEAL, NormalBlending, 5, 0.52, 7, (t, m, mat) => {
      wide(m, 290 * (0.2 + 0.8 * easeOut(Math.min(1, t * 1.5))));
      mat.opacity = 0.95 * Math.pow(1 - t, 0.9);
    }, 0.03);
    flat(this.wave, TEAL_LIGHT, undefined, 6, 0.42, 9, (t, m, mat) => {
      wide(m, 286 * (0.2 + 0.8 * easeOut(Math.min(1, t * 1.5))));
      mat.opacity = 0.75 * Math.pow(1 - t, 1.4);
    }, 0.03);
    for (const [color, height, k] of [[TEAL, 105, 1], [WHITE, 46, 0.97]] as const) {
      const mat = fx.flatMat(fx.tex.column, color);
      const m = new Mesh(this.shell, mat);
      m.position.set(at.x, 3, at.y);
      m.renderOrder = 7;
      fx.add(m, 0.46, (t) => {
        const r = 268 * k * (0.2 + 0.8 * easeOut(Math.min(1, t * 1.6)));
        m.scale.set(r, height * (1 - 0.55 * t), r);
        mat.opacity = 0.75 * Math.pow(1 - t, 1.3);
      }, () => mat.dispose(), 0.03);
    }
    fx.flash(at, 50, 620, TEAL, 0.24);
    fx.flash(at, 50, 400, TEAL_LIGHT, 0.17);
    fx.flash(at, 50, 230, WHITE, 0.14);
    fx.groundGlow(at, 300, TEAL, 0.4, 0.8);
    this.slivers(new Vector3(at.x, 50, at.y), new Vector3(0, 0.75, 0), 26, 1.25);

    // Dark strands torn down out of the sky behind the blow.
    const smat = fx.spriteMat(this.strands, WHITE, false, NormalBlending);
    const strands = new Sprite(smat);
    strands.center.set(0.5, 0.08);
    strands.renderOrder = 6;
    strands.position.set(at.x, 30, at.y);
    fx.add(strands, 0.34, (t) => {
      strands.scale.set(130 * (1 - 0.4 * t), 620 * (1 - 0.35 * t), 1);
      smat.opacity = Math.pow(1 - t, 1.2);
    }, () => smat.dispose());

    // Earth thrown up, dust rolling out under the gust, and the air still turning after it.
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rand(120, 620);
      fx.spawn('smoke', { at: { x: at.x + Math.cos(a) * 30, y: at.y + Math.sin(a) * 30 }, h: 10, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vh: rand(180, 640), life: rand(0.5, 1), size: rand(7, 17), endSize: 0.6, color: i % 3 ? 0x2a2119 : 0x5d4c39, alpha: 0.95, shape: Shape.Mote, drag: 1.6, gravity: 1500 });
    }
    this.puffs(at, 14, 0xc4b496, 0.42, 420, 60);
    for (let i = 0; i < 9; i++) {
      const a0 = Math.random() * Math.PI * 2;
      const r1 = rand(130, 235);
      const spin = rand(1.6, 3);
      const y = rand(8, 60);
      fx.lines.add({
        life: rand(0.5, 0.8),
        delay: rand(0.02, 0.12),
        rise: 0.05,
        width: rand(5, 10),
        color: WHITE,
        endColor: TEAL,
        profile: 'head',
        path: (u, t, out) => {
          const r = 40 + (r1 - 40) * easeOut(Math.min(1, t * 2));
          const a = a0 + spin * easeOut(t) + 1.2 * u;
          out.set(at.x + Math.cos(a) * r, y + 26 * t, at.y + Math.sin(a) * r);
        },
      });
    }
  }

  private drop(id: number): void {
    const g = this.gales.get(id);
    if (!g) return;
    g.sword.removeFromParent();
    g.sword.material.dispose();
    this.gales.delete(id);
  }

  /** Moves every one on by a frame and plays whatever falls due. */
  step(dt: number): void {
    const fx = this.fx;
    for (const [id, g] of this.gales) {
      // Online it starts a moment late on the target's screen: run a little fast, and be done in time.
      const rest = g.seconds - g.age;
      if (rest > 0 && !g.broken) g.age += Math.min(rest, dt * (g.left > 0 ? Math.min(1.4, Math.max(0.8, rest / g.left)) : 3));
      else g.age += dt;
      if (g.broken) {
        if (g.age - g.broken.age > DROP) this.drop(id);
        continue;
      }
      const k = g.age / g.seconds;
      while (g.cuts < CUTS.length && k >= CUTS[g.cuts]) this.strike(g, g.cuts++);
      if (!g.raised && k >= RAISE_AT) {
        g.raised = true;
        this.raise(g);
      }
      if (!g.landed && k >= LAND_AT) {
        g.landed = true;
        this.land(g);
      }
      if (!g.slammed && k >= 1) {
        g.slammed = true;
        this.slam(g);
      }
      if (g.age > g.seconds + RECOVER) {
        this.drop(id);
        continue;
      }
      // The raised sword burning blue, brighter until he drops.
      const lit = k >= RAISE_AT && k < LAND_AT;
      g.sword.visible = lit;
      if (lit) {
        const p = clamp01((k - RAISE_AT) / (DROP_AT - RAISE_AT));
        const fall = clamp01((k - DROP_AT) / (LAND_AT - DROP_AT));
        g.sword.position.set(g.at.x + g.dir.x * 70 * fall, this.casterLift(g) + g.h * (1.5 - 1.1 * fall), g.at.y + g.dir.y * 70 * fall);
        g.sword.scale.setScalar((120 + 170 * p) * (0.9 + 0.1 * Math.sin(fx.time * 40)));
        g.sword.material.opacity = 0.35 + 0.65 * p;
        g.sword.material.rotation = fx.time * 1.6;
      }
      if (k >= 1) continue;
      // Air holding them up: strands climbing from the ground, dust turning under them.
      g.acc += 34 * dt;
      while (g.acc >= 1) {
        g.acc -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = rand(35, 120);
        const c = Math.random() < 0.6 ? g.foe : g.at;
        fx.spawn('glow', { at: { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }, h: rand(4, 30), vx: -Math.sin(a) * 160, vy: Math.cos(a) * 160, vh: rand(120, 300), life: rand(0.3, 0.55), size: rand(10, 20), endSize: 0.2, color: WHITE, endColor: TEAL, shape: Shape.Mote, drag: 1 });
      }
    }
  }
}

