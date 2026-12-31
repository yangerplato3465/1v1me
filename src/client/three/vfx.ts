import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Blending,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import type { Vec } from '../../sim/math';
import { BrawlFx } from './brawl';
import { GaleFx } from './gale';
import { UltFx } from './ults';
import { RibbonLayer, makeLaneTexture, makeLineTexture, makeStreakTexture } from './ribbons';

/**
 * Spell effects in 3D, built the way League's VFX style guide describes them: one bright,
 * opaque focal element per effect (a flash, a ring, a crown of stars) with softer secondary
 * layers around it, and a three-beat life: a short tell, a peak in the first quarter of the
 * effect, then a smooth non-linear fade that hands the ground back. Sizes follow importance
 * and the real gameplay area, so a mark, a stun or a burn reads at a glance from the
 * top-down camera without hiding the champion under it.
 *
 * Positions are sim coordinates (x, y on the ground) plus a height, like everything else.
 */

// ---------------------------------------------------------------- textures

const CELL = 128;
const ATLAS_CELLS = 4;
/** Particle shapes, cells of one atlas texture. */
export const Shape = { Glow: 0, Star: 1, Puff: 2, Ring: 3, Chevron: 4, Flame: 5, Streak: 6, Mote: 7, Wisp: 8 } as const;
export type Shape = (typeof Shape)[keyof typeof Shape];
/** Shapes that keep their drawn orientation (flames up, chevrons down) instead of a random turn. */
const UPRIGHT = new Set<number>([Shape.Flame, Shape.Chevron]);

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

function texture(c: HTMLCanvasElement): Texture {
  const t = new CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  return t;
}

function radial(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, stops: [number, number][]): void {
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [at, a] of stops) gr.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = gr;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
}

/** A soft streak: a radial glow squashed along one axis. */
function ray(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, squash: number, angle: number): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.scale(1, squash);
  radial(g, 0, 0, r, [[0, 1], [0.35, 0.45], [1, 0]]);
  g.restore();
}

function makeAtlas(): Texture {
  const [c, g] = canvas(CELL * ATLAS_CELLS);
  const draw = (cell: Shape, fn: (cx: number, cy: number, r: number) => void) => {
    const x = (cell % ATLAS_CELLS) * CELL;
    const y = Math.floor(cell / ATLAS_CELLS) * CELL;
    g.save();
    g.beginPath();
    g.rect(x, y, CELL, CELL);
    g.clip();
    fn(x + CELL / 2, y + CELL / 2, CELL / 2);
    g.restore();
  };
  draw(Shape.Glow, (cx, cy, r) => radial(g, cx, cy, r, [[0, 1], [0.2, 0.75], [0.5, 0.25], [1, 0]]));
  draw(Shape.Star, (cx, cy, r) => {
    radial(g, cx, cy, r * 0.45, [[0, 1], [0.4, 0.5], [1, 0]]);
    ray(g, cx, cy, r, 0.09, 0);
    ray(g, cx, cy, r, 0.09, Math.PI / 2);
    ray(g, cx, cy, r * 0.55, 0.07, Math.PI / 4);
    ray(g, cx, cy, r * 0.55, 0.07, -Math.PI / 4);
  });
  draw(Shape.Puff, (cx, cy, r) => {
    // Overlapping soft blobs: a cloud with an uneven edge.
    const blobs = [[0, 0, 0.62], [-0.28, -0.12, 0.42], [0.26, -0.2, 0.4], [0.18, 0.24, 0.44], [-0.22, 0.22, 0.38], [0.02, -0.32, 0.34]];
    for (const [ox, oy, k] of blobs) radial(g, cx + ox * r, cy + oy * r, r * k, [[0, 0.55], [0.6, 0.3], [1, 0]]);
  });
  draw(Shape.Ring, (cx, cy, r) => {
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0)');
    gr.addColorStop(0.8, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
  });
  draw(Shape.Chevron, (cx, cy, r) => {
    // A downward V, soft-edged: "weighed down".
    g.shadowColor = 'white';
    g.shadowBlur = 14;
    g.strokeStyle = 'white';
    g.lineWidth = r * 0.22;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - r * 0.55, cy - r * 0.3);
    g.lineTo(cx, cy + r * 0.3);
    g.lineTo(cx + r * 0.55, cy - r * 0.3);
    g.stroke();
  });
  draw(Shape.Flame, (cx, cy, r) => {
    // A teardrop pointing up, hot at its base.
    g.shadowColor = 'white';
    g.shadowBlur = 18;
    const gr = g.createLinearGradient(cx, cy - r, cx, cy + r);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    gr.addColorStop(0.85, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0.6)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(cx, cy - r * 0.88);
    g.bezierCurveTo(cx + r * 0.2, cy - r * 0.3, cx + r * 0.52, cy + r * 0.1, cx + r * 0.42, cy + r * 0.48);
    g.bezierCurveTo(cx + r * 0.3, cy + r * 0.82, cx - r * 0.3, cy + r * 0.82, cx - r * 0.42, cy + r * 0.48);
    g.bezierCurveTo(cx - r * 0.52, cy + r * 0.1, cx - r * 0.2, cy - r * 0.3, cx, cy - r * 0.88);
    g.fill();
  });
  draw(Shape.Streak, (cx, cy, r) => ray(g, cx, cy, r, 0.16, 0));
  draw(Shape.Wisp, (cx, cy, r) => {
    // A torn scrap of energy: thick jagged strands running side by side, in a faint cloud.
    radial(g, cx, cy, r * 0.8, [[0, 0.4], [0.5, 0.18], [1, 0]]);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    g.strokeStyle = 'white';
    g.lineCap = g.lineJoin = 'round';
    g.shadowColor = 'white';
    g.shadowBlur = 12;
    for (let k = 0; k < 3; k++) {
      const a = 0.6 + rnd() * 0.35;
      const off = (k - 1) * r * 0.3 + rnd() * r * 0.1;
      g.beginPath();
      const len = r * (k === 1 ? 0.72 : 0.45);
      const slip = rnd() * r * 0.15;
      for (let i = 0; i <= 4; i++) {
        const d = (i / 4 - 0.5) * 2 * len + slip;
        const jag = off + (i % 2 ? 1 : -1) * r * (0.1 + 0.08 * rnd());
        const x = cx + Math.cos(a) * d - Math.sin(a) * jag;
        const y = cy + Math.sin(a) * d + Math.cos(a) * jag;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.globalAlpha = 0.5 + 0.3 * Math.abs(rnd());
      g.lineWidth = 7 + 7 * Math.abs(rnd());
      g.stroke();
    }
  });
  draw(Shape.Mote, (cx, cy, r) => radial(g, cx, cy, r * 0.5, [[0, 1], [0.3, 0.9], [0.55, 0.3], [1, 0]]));
  return texture(c);
}

function makeGlow(): Texture {
  const [c, g] = canvas(128);
  radial(g, 64, 64, 64, [[0, 1], [0.15, 0.8], [0.4, 0.3], [1, 0]]);
  return texture(c);
}

/** A soft ring, bright right out to its edge: drawn at radius r, r is where it visibly ends. */
function makeRing(): Texture {
  const [c, g] = canvas(256);
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.66, 'rgba(255,255,255,0.04)');
  gr.addColorStop(0.93, 'rgba(255,255,255,1)');
  gr.addColorStop(0.97, 'rgba(255,255,255,0.8)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  return texture(c);
}

/** A runed circle: a ring with short ticks around it, turning under a marked or exhausted unit. */
function makeSigil(): Texture {
  const [c, g] = canvas(256);
  g.translate(128, 128);
  g.shadowColor = 'white';
  g.shadowBlur = 10;
  g.strokeStyle = 'white';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(0, 0, 104, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0, 0, 84, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const long = i % 3 === 0;
    g.lineWidth = long ? 6 : 4;
    g.beginPath();
    g.moveTo(Math.cos(a) * 86, Math.sin(a) * 86);
    g.lineTo(Math.cos(a) * (long ? 120 : 102), Math.sin(a) * (long ? 120 : 102));
    g.stroke();
  }
  return texture(c);
}

/** Three spiral arms: a slow drags round the unit's feet. */
function makeSwirl(): Texture {
  const [c, g] = canvas(256);
  g.translate(128, 128);
  g.shadowColor = 'white';
  g.shadowBlur = 12;
  for (let arm = 0; arm < 3; arm++) {
    for (let i = 0; i < 60; i++) {
      const t = i / 59;
      const a = (arm / 3) * Math.PI * 2 + t * Math.PI * 1.25;
      const r = 40 + t * 76;
      g.fillStyle = `rgba(255,255,255,${(0.9 * Math.sin(Math.PI * t)).toFixed(3)})`;
      g.beginPath();
      g.arc(Math.cos(a) * r, Math.sin(a) * r, 3 + 7 * Math.sin(Math.PI * t), 0, Math.PI * 2);
      g.fill();
    }
  }
  return texture(c);
}

/** Bright at the foot, gone at the top: a column of light. */
function makeColumn(): Texture {
  const [c, g] = canvas(64);
  const gr = g.createLinearGradient(0, 64, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return texture(c);
}

// ---------------------------------------------------------------- timing curves

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
/** The three-beat alpha: up over `rise` of the life, then a falling-off fade. */
export function lifeAlpha(t: number, rise = 0.12): number {
  if (t < rise) return t / rise;
  const u = (t - rise) / (1 - rise);
  return Math.pow(1 - clamp01(u), 1.6);
}

/**
 * How high something that hits along the ground is drawn. The camera looks down at a slant, so
 * whatever is drawn at height h appears about 2/3 h further up the screen than where it hits.
 */
export const LOW = 24;
/** From the hands (height h) down to the ground lane it hits, by the first third of the way. */
const settle = (h: number, u: number) => LOW + (h - LOW) * Math.pow(1 - Math.min(1, u * 3), 2);

/** Hex color (as authored, sRGB) to 0..1 channels, for the particle shader's raw output. */
function rgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- particles

export interface ParticleSpec {
  /** Ground position and height. */
  at: Vec;
  h: number;
  /** Velocity: ground (vx, vy) and up (vh), units per second. */
  vx?: number;
  vy?: number;
  vh?: number;
  life: number;
  size: number;
  /** Size at the end of life, as a multiple of `size`. */
  endSize?: number;
  color: number;
  /** Color it turns to by the end. */
  endColor?: number;
  alpha?: number;
  shape: Shape;
  /** Pulls down (positive) or lifts (negative), units/s². */
  gravity?: number;
  /** Velocity lost per second, 0..∞. */
  drag?: number;
  spin?: number;
  rot?: number;
  rise?: number;
}

const VERTEX = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
attribute float aFrame;
attribute float aRot;
uniform float uScale;
varying vec4 vColor;
varying float vFrame;
varying float vRot;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / -mv.z;
  vColor = aColor;
  vFrame = aFrame;
  vRot = aRot;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec4 vColor;
varying float vFrame;
varying float vRot;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vRot), s = sin(vRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) discard;
  vec2 cell = vec2(mod(vFrame, ${ATLAS_CELLS}.0), floor(vFrame / ${ATLAS_CELLS}.0));
  // The canvas is uploaded flipped: its top row is v = 1.
  vec2 uv = vec2((cell.x + p.x) / ${ATLAS_CELLS}.0, 1.0 - (cell.y + p.y) / ${ATLAS_CELLS}.0);
  vec4 t = texture2D(uMap, uv);
  gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
  if (gl_FragColor.a < 0.003) discard;
}`;

/** A wind wall's curtain: streaks of wind racing across it, rising from the ground. */
const WALL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const WALL_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform float uSpeed;
uniform float uRepeat;
uniform float uRise;
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  if (vUv.y > uRise) discard;
  float a1 = texture2D(uMap, vec2(vUv.x * uRepeat + uTime * uSpeed, vUv.y * 1.7 + uTime * 0.06)).a;
  float a2 = texture2D(uMap, vec2(vUv.x * uRepeat * 0.6 - uTime * uSpeed * 0.55 + 0.3, vUv.y * 1.1 + 0.41)).a;
  float streak = clamp(pow(a1, 1.6) + 0.55 * pow(a2, 1.6), 0.0, 1.0);
  float ends = smoothstep(0.0, 0.12, vUv.x) * smoothstep(0.0, 0.12, 1.0 - vUv.x);
  float vert = smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(uRise * 0.3, uRise, vUv.y));
  float low = 0.16 * (1.0 - smoothstep(0.0, 0.35, vUv.y));
  float a = uOpacity * ends * vert * (0.03 + low + streak);
  gl_FragColor = vec4(uColor * (0.45 + 0.8 * streak), a);
}`;

/** One pool of point-sprite particles, simulated on the CPU and drawn in a single call. */
class ParticleLayer {
  readonly points: Points;
  private readonly material: ShaderMaterial;
  private n = 0;
  private readonly f: Record<'px' | 'py' | 'pz' | 'vx' | 'vy' | 'vz' | 'age' | 'life' | 's0' | 's1' | 'a' | 'grav' | 'drag' | 'rot' | 'spin' | 'rise' | 'frame', Float32Array>;
  private readonly c0: Float32Array;
  private readonly c1: Float32Array;
  private readonly gPos: Float32Array;
  private readonly gCol: Float32Array;
  private readonly gSize: Float32Array;
  private readonly gFrame: Float32Array;
  private readonly gRot: Float32Array;
  private readonly geometry = new BufferGeometry();

  constructor(private readonly cap: number, atlas: Texture, blending: Blending, depthTest: boolean) {
    const arr = () => new Float32Array(cap);
    this.f = { px: arr(), py: arr(), pz: arr(), vx: arr(), vy: arr(), vz: arr(), age: arr(), life: arr(), s0: arr(), s1: arr(), a: arr(), grav: arr(), drag: arr(), rot: arr(), spin: arr(), rise: arr(), frame: arr() };
    this.c0 = new Float32Array(cap * 3);
    this.c1 = new Float32Array(cap * 3);
    this.gPos = new Float32Array(cap * 3);
    this.gCol = new Float32Array(cap * 4);
    this.gSize = new Float32Array(cap);
    this.gFrame = new Float32Array(cap);
    this.gRot = new Float32Array(cap);
    this.geometry.setAttribute('position', new BufferAttribute(this.gPos, 3));
    this.geometry.setAttribute('aColor', new BufferAttribute(this.gCol, 4));
    this.geometry.setAttribute('aSize', new BufferAttribute(this.gSize, 1));
    this.geometry.setAttribute('aFrame', new BufferAttribute(this.gFrame, 1));
    this.geometry.setAttribute('aRot', new BufferAttribute(this.gRot, 1));
    this.geometry.setDrawRange(0, 0);
    this.material = new ShaderMaterial({
      uniforms: { uMap: { value: atlas }, uScale: { value: 800 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest,
      blending,
    });
    this.points = new Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = depthTest ? 6 : 8;
  }

  set scale(v: number) {
    this.material.uniforms.uScale.value = v;
  }

  spawn(s: ParticleSpec): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const f = this.f;
    f.px[i] = s.at.x;
    f.py[i] = s.h;
    f.pz[i] = s.at.y;
    f.vx[i] = s.vx ?? 0;
    f.vy[i] = s.vh ?? 0;
    f.vz[i] = s.vy ?? 0;
    f.age[i] = 0;
    f.life[i] = s.life;
    f.s0[i] = s.size;
    f.s1[i] = s.size * (s.endSize ?? 0.3);
    f.a[i] = s.alpha ?? 1;
    f.grav[i] = s.gravity ?? 0;
    f.drag[i] = s.drag ?? 0;
    f.rot[i] = s.rot ?? (UPRIGHT.has(s.shape) ? 0 : Math.random() * Math.PI * 2);
    f.spin[i] = s.spin ?? 0;
    f.rise[i] = s.rise ?? 0.12;
    f.frame[i] = s.shape;
    const a = rgb(s.color);
    const b = rgb(s.endColor ?? s.color);
    this.c0.set(a, i * 3);
    this.c1.set(b, i * 3);
  }

  update(dt: number): void {
    const f = this.f;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const age = f.age[i] + dt;
      if (age >= f.life[i]) continue;
      // Compact: survivors move down over the dead.
      if (w !== i) {
        for (const k of Object.keys(f) as (keyof typeof f)[]) f[k][w] = f[k][i];
        this.c0.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.c1.copyWithin(w * 3, i * 3, i * 3 + 3);
      }
      f.age[w] = age;
      const damp = Math.exp(-f.drag[w] * dt);
      f.vx[w] *= damp;
      f.vz[w] *= damp;
      f.vy[w] = f.vy[w] * damp - f.grav[w] * dt;
      f.px[w] += f.vx[w] * dt;
      f.py[w] = Math.max(1, f.py[w] + f.vy[w] * dt);
      f.pz[w] += f.vz[w] * dt;
      f.rot[w] += f.spin[w] * dt;
      const t = age / f.life[w];
      this.gPos[w * 3] = f.px[w];
      this.gPos[w * 3 + 1] = f.py[w];
      this.gPos[w * 3 + 2] = f.pz[w];
      for (let k = 0; k < 3; k++) this.gCol[w * 4 + k] = this.c0[w * 3 + k] + (this.c1[w * 3 + k] - this.c0[w * 3 + k]) * t;
      this.gCol[w * 4 + 3] = f.a[w] * lifeAlpha(t, f.rise[w]);
      this.gSize[w] = f.s0[w] + (f.s1[w] - f.s0[w]) * easeOut(t);
      this.gFrame[w] = f.frame[w];
      this.gRot[w] = f.rot[w];
      w++;
    }
    this.n = w;
    this.geometry.setDrawRange(0, w);
    for (const name of ['position', 'aColor', 'aSize', 'aFrame', 'aRot']) (this.geometry.attributes[name] as BufferAttribute).needsUpdate = true;
  }

  get count(): number {
    return this.n;
  }
}

// ---------------------------------------------------------------- timed meshes

interface Timed {
  obj: Object3D;
  age: number;
  life: number;
  delay: number;
  tick: (t: number) => void;
  dispose: () => void;
}

/** What the renderer reads off a unit to dress it: one flag per lasting effect. */
export interface UnitFxState {
  stunned: boolean;
  slowed: boolean;
  burning: boolean;
  exhausted: boolean;
  /** Echo Strike's mark: the monk can dash to it. */
  sonicMarked: boolean;
  /** Seconds left on Rune Orb's mark (0: none). */
  flux: number;
  /** Seconds left on a ready Steel Tempest whirlwind (0: not ready). */
  stormReady?: number;
  /** Knocked into the air. */
  airborne?: boolean;
  /** Arcanopulse gathering: 0 none, up to 1 at full charge. */
  charge?: number;
  /** Arcanopulse let go and about to fire: 0 none, up to 1 as it fires. */
  release?: number;
  /** Which way the unit faces (sim radians), for what it holds in its hands. */
  facing?: number;
}

/** What the renderer passes to dress a delayed blast's landing spot. */
export interface ZoneFx {
  id: number;
  pos: Vec;
  radius: number;
  centerRadius: number;
  /** 0 when cast, 1 as it lands. */
  k: number;
}

/** What the renderer passes for each wind wall. */
export interface WallFx {
  id: number;
  pos: Vec;
  dir: Vec;
  width: number;
  remaining: number;
  total: number;
}

interface ZoneRig {
  root: Group;
  sigil: Mesh;
  inner: Mesh;
  column: Mesh;
  acc: number;
  seen: boolean;
}

interface WallRig {
  root: Group;
  sheets: { mesh: Mesh; mat: ShaderMaterial; peak: number }[];
  base: Mesh;
  acc: number;
  motes: number;
  seen: boolean;
}

/** The lasting pieces hung on one unit, made the first time they are needed. */
interface UnitRig {
  root: Group;
  crown?: Group;
  stars?: Sprite[];
  halo?: Mesh;
  markRing?: Mesh;
  markSigil?: Mesh;
  swirl?: Mesh;
  burnGlow?: Mesh;
  heat?: Sprite;
  exhaustDark?: Mesh;
  exhaustRing?: Mesh;
  flux?: Group;
  fluxOrb?: Sprite;
  fluxCore?: Sprite;
  fluxRunes?: Sprite;
  fluxMotes?: Sprite[];
  fluxRing?: Mesh;
  whirl?: Mesh;
  storm?: boolean;
  orb?: Sprite;
  orbCore?: Sprite;
  chargeSigil?: Mesh;
  acc: Record<string, number>;
  pulse: number;
  seen: boolean;
}

export const STUN_COLOR = 0xffe066;
export const SLOW_COLOR = 0x7fd3ff;
export const KI_GOLD = 0xffb347;
const KI_HOT = 0xfff1c9;
const FIRE_HOT = 0xffd36b;
const FIRE = 0xff6a1f;
const FIRE_DEEP = 0xe0280f;
const EXHAUST_DARK = 0x2b1626;
const EXHAUST_OCHRE = 0xc9a25e;
const SHIFT_GOLD = 0xffd770;
const FLUX_GOLD = 0xffc24a;
const FLUX_ORANGE = 0xff8a26;
const FLUX_CORE = 0xfff3c4;
const SHIFT_CYAN = 0x6fe3ff;
/** Arcane Bolt's gold. */
const ARC_GOLD = 0xffbf3f;
const ARC_LIGHT = 0xffe9a8;
/** The swordsman's wind. */
const WIND = 0xcfe8ff;
const WIND_DEEP = 0x7fb8e8;
/** The artillery mage's arcane blue. */
const ARCANE = 0x5cc8ff;
const ARCANE_LIGHT = 0xc9f1ff;
const ARCANE_DEEP = 0x2f6fd6;
const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);

export interface P3 {
  x: number;
  y: number;
  z: number;
}
/** A sim ground point at a height, in three's coordinates. */
export const p3 = (at: Vec, h: number): P3 => ({ x: at.x, y: h, z: at.y });

export class Vfx {
  readonly root = new Group();
  /** Additive glows that sit in the world (hidden behind bodies). */
  private readonly glow: ParticleLayer;
  /** Additive sparks of an impact, drawn over the body they burst from. */
  private readonly over: ParticleLayer;
  /** Dark smoke, normally blended. */
  private readonly smoke: ParticleLayer;
  private readonly timed: Timed[] = [];
  private readonly rigs = new Map<number, UnitRig>();
  private readonly zoneRigs = new Map<number, ZoneRig>();
  private readonly wallRigs = new Map<number, WallRig>();
  /** Lines of light in the world (wind, lightning, beams), hidden behind bodies. */
  readonly lines: RibbonLayer;
  /** Lines drawn over everything: slashes and the crackle of a hit. */
  readonly linesOver: RibbonLayer;
  /** The camera's forward, right and up, for lines that face it. */
  private readonly view = new Vector3(0, -1, 0);
  private readonly right = new Vector3(1, 0, 0);
  private readonly camUp = new Vector3(0, 0, -1);
  /** The textures effects are built from. */
  readonly tex: { glow: Texture; ring: Texture; sigil: Texture; swirl: Texture; column: Texture; star: Texture; lane: Texture; streak: Texture };
  /** A unit square lying on the ground. */
  readonly plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly column = new CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0);
  /** Seconds since the start, for flicker and turning. */
  time = 0;
  /** The Wayfinder's and the Ascendant's ultimates. */
  readonly ults = new UltFx(this);
  /** The Exiled Blade's ultimate. */
  readonly gales = new GaleFx(this);
  /** The two bruisers' blade work and fire. */
  readonly brawl = new BrawlFx(this);

  constructor() {
    const atlas = makeAtlas();
    this.glow = new ParticleLayer(2600, atlas, AdditiveBlending, true);
    this.over = new ParticleLayer(1400, atlas, AdditiveBlending, false);
    this.smoke = new ParticleLayer(900, atlas, NormalBlending, true);
    const [sc, sg] = canvas(128);
    radial(sg, 64, 64, 40, [[0, 1], [0.4, 0.5], [1, 0]]);
    ray(sg, 64, 64, 64, 0.1, 0);
    ray(sg, 64, 64, 64, 0.1, Math.PI / 2);
    this.tex = { glow: makeGlow(), ring: makeRing(), sigil: makeSigil(), swirl: makeSwirl(), column: makeColumn(), star: texture(sc), lane: makeLaneTexture(), streak: makeStreakTexture() };
    const line = makeLineTexture();
    this.lines = new RibbonLayer(700, RIBBON_POINTS, line, true);
    this.linesOver = new RibbonLayer(300, RIBBON_POINTS, line, false);
    this.root.add(this.smoke.points, this.glow.points, this.over.points, this.lines.mesh, this.linesOver.mesh);
  }

  /** Steps everything; call once a frame before rendering. */
  update(dt: number, camera: PerspectiveCamera, bufferHeight: number): void {
    this.time += dt;
    this.ults.step(dt);
    this.gales.step(dt);
    const scale = bufferHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.glow.scale = scale;
    this.over.scale = scale;
    this.smoke.scale = scale;
    this.glow.update(dt);
    this.over.update(dt);
    this.smoke.update(dt);
    camera.getWorldDirection(this.view);
    this.right.crossVectors(this.view, UP).normalize();
    this.camUp.crossVectors(this.right, this.view).normalize();
    this.lines.update(dt, this.view);
    this.linesOver.update(dt, this.view);
    for (const rig of this.wallRigs.values()) for (const sh of rig.sheets) sh.mat.uniforms.uTime.value = this.time;
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const fx = this.timed[i];
      fx.age += dt;
      if (fx.age < fx.delay) {
        fx.obj.visible = false;
        continue;
      }
      const t = (fx.age - fx.delay) / fx.life;
      if (t >= 1) {
        fx.obj.removeFromParent();
        fx.dispose();
        this.timed.splice(i, 1);
        continue;
      }
      fx.obj.visible = true;
      fx.tick(t);
    }
  }

  // ---------------------------------------------------------------- building blocks

  spawn(layer: 'glow' | 'over' | 'smoke', s: ParticleSpec): void {
    this[layer].spawn(s);
  }

  add(obj: Object3D, life: number, tick: (t: number) => void, dispose: () => void, delay = 0): void {
    obj.visible = delay <= 0;
    this.root.add(obj);
    this.timed.push({ obj, age: 0, life, delay, tick, dispose });
    if (delay <= 0) tick(0);
  }

  spriteMat(map: Texture, color: number, depthTest: boolean, blending: Blending = AdditiveBlending): SpriteMaterial {
    return new SpriteMaterial({ map, color, blending, depthWrite: false, depthTest, transparent: true, toneMapped: false });
  }

  flatMat(map: Texture, color: number, blending: Blending = AdditiveBlending): MeshBasicMaterial {
    return new MeshBasicMaterial({ map, color, blending, depthWrite: false, transparent: true, toneMapped: false, side: DoubleSide });
  }

  /** A hot glow that blooms and dies: the focal point of an impact. */
  flash(at: Vec, h: number, size: number, color: number, life = 0.22, delay = 0): void {
    const mat = this.spriteMat(this.tex.glow, color, false);
    const s = new Sprite(mat);
    s.position.set(at.x, h, at.y);
    s.renderOrder = 9;
    this.add(s, life, (t) => {
      const k = 0.55 + 0.45 * easeOut(Math.min(1, t * 3));
      s.scale.setScalar(size * k);
      mat.opacity = Math.pow(1 - t, 2);
    }, () => mat.dispose(), delay);
  }

  /** A shockwave ring that faces the camera and races outward. */
  shock(at: Vec, h: number, r0: number, r1: number, color: number, life = 0.35, delay = 0, peak = 1): void {
    const mat = this.spriteMat(this.tex.ring, color, false);
    const s = new Sprite(mat);
    s.position.set(at.x, h, at.y);
    s.renderOrder = 9;
    this.add(s, life, (t) => {
      s.scale.setScalar(2 * (r0 + (r1 - r0) * easeOut(t)));
      mat.opacity = peak * lifeAlpha(t, 0.08);
    }, () => mat.dispose(), delay);
  }

  /** A ring flat on the ground, growing (or shrinking, if r1 < r0). */
  groundRing(at: Vec, r0: number, r1: number, color: number, life = 0.45, delay = 0, peak = 1, blending: Blending = AdditiveBlending): void {
    const mat = this.flatMat(this.tex.ring, color, blending);
    const m = new Mesh(this.plane, mat);
    m.position.set(at.x, 4, at.y);
    m.renderOrder = 3;
    this.add(m, life, (t) => {
      const r = r0 + (r1 - r0) * easeOut(t);
      m.scale.set(2 * r, 1, 2 * r);
      mat.opacity = peak * lifeAlpha(t, 0.1);
    }, () => mat.dispose(), delay);
  }

  /** A soft pool of light on the ground (a dark one, a scorch, with normal blending). */
  groundGlow(at: Vec, r: number, color: number, life = 0.5, peak = 0.7, blending: Blending = AdditiveBlending): void {
    const mat = this.flatMat(this.tex.glow, color, blending);
    const m = new Mesh(this.plane, mat);
    m.position.set(at.x, 3, at.y);
    m.renderOrder = 3;
    this.add(m, life, (t) => {
      m.scale.set(2 * r * (0.8 + 0.2 * t), 1, 2 * r * (0.8 + 0.2 * t));
      mat.opacity = peak * lifeAlpha(t, 0.1);
    }, () => mat.dispose());
  }

  /** A column of light standing on the spot. */
  pillar(at: Vec, r: number, height: number, color: number, life = 0.4, delay = 0): void {
    const mat = new MeshBasicMaterial({ map: this.tex.column, color, blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, side: DoubleSide });
    const m = new Mesh(this.column, mat);
    m.position.set(at.x, 0, at.y);
    m.renderOrder = 7;
    this.add(m, life, (t) => {
      const w = r * (0.55 + 0.45 * easeOut(t));
      m.scale.set(w, height * (0.7 + 0.3 * easeOut(Math.min(1, t * 2))), w);
      mat.opacity = 0.85 * lifeAlpha(t, 0.1);
    }, () => mat.dispose(), delay);
  }

  /** Sparks thrown out from a point. */
  sparks(at: Vec, h: number, count: number, color: number, endColor: number, speed: number, opts: { up?: number; size?: number; life?: number; shape?: Shape; flat?: boolean } = {}): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = opts.flat ? rand(-0.15, 0.35) : rand(-0.6, 1);
      const v = speed * rand(0.55, 1.15);
      this.spawn('over', {
        at,
        h,
        vx: Math.cos(a) * Math.cos(el) * v,
        vy: Math.sin(a) * Math.cos(el) * v,
        vh: Math.sin(el) * v + (opts.up ?? 0),
        life: (opts.life ?? 0.4) * rand(0.7, 1.2),
        size: (opts.size ?? 26) * rand(0.7, 1.3),
        endSize: 0.2,
        color,
        endColor,
        shape: opts.shape ?? (i % 3 === 0 ? Shape.Star : Shape.Mote),
        drag: 5,
        gravity: 260,
        rise: 0.05,
      });
    }
  }

  /**
   * A lane of light flat on the ground, `width` across, from `from` along `dir`: a spell's
   * real footprint. With `grow`, it runs out to full length over that fraction of its life.
   */
  groundLane(from: Vec, dir: Vec, length: number, width: number, color: number, life: number, peak = 0.8, grow = 0): void {
    const mat = this.flatMat(this.tex.lane, color);
    const m = new Mesh(this.plane, mat);
    m.renderOrder = 3;
    m.rotation.y = -Math.atan2(dir.y, dir.x);
    this.add(m, life, (t) => {
      const len = length * (grow > 0 ? easeOut(Math.min(1, t / grow)) : 1);
      m.scale.set(Math.max(1, len), 1, width);
      m.position.set(from.x + (dir.x * len) / 2, 3.5, from.y + (dir.y * len) / 2);
      mat.opacity = peak * lifeAlpha(t, 0.05);
    }, () => mat.dispose());
  }

  /**
   * A flash of light round everything a blast hit: it snaps out to `radius`, stays there, and
   * fades. For rings that say how far something reached; groundRing is for show.
   */
  hitRing(at: Vec, radius: number, color: number, life = 0.45, peak = 1): void {
    const mat = this.flatMat(this.tex.ring, color);
    const m = new Mesh(this.plane, mat);
    m.position.set(at.x, 4, at.y);
    m.renderOrder = 3;
    this.add(m, life, (t) => {
      const r = radius * (0.6 + 0.4 * easeOut(Math.min(1, t / 0.2)));
      m.scale.set(2 * r, 1, 2 * r);
      mat.opacity = peak * lifeAlpha(t, 0.05);
    }, () => mat.dispose());
  }

  /** A jagged bolt of lightning from a to b, struck afresh every `flicker` seconds. */
  lightning(a: P3, b: P3, opts: { life?: number; width?: number; color?: number; endColor?: number; amp?: number; flicker?: number; delay?: number; over?: boolean; alpha?: number } = {}): void {
    const n = RIBBON_POINTS;
    const offs = new Float32Array(n * 3);
    const axis = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    const len = axis.length();
    if (len < 1) return;
    axis.divideScalar(len);
    const p1 = new Vector3().crossVectors(axis, Math.abs(axis.y) < 0.9 ? UP : X_AXIS).normalize();
    const p2 = new Vector3().crossVectors(axis, p1).normalize();
    const amp = opts.amp ?? len * 0.08;
    const life = opts.life ?? 0.25;
    const flicker = opts.flicker ?? 0.04;
    let struck = -1;
    const strike = () => {
      let o1 = 0;
      let o2 = 0;
      for (let i = 0; i < n; i++) {
        o1 = o1 * 0.4 + rand(-1, 1);
        o2 = o2 * 0.4 + rand(-1, 1);
        const taper = Math.pow(Math.sin((Math.PI * i) / (n - 1)), 0.6) * amp;
        offs[i * 3] = (p1.x * o1 + p2.x * o2) * taper;
        offs[i * 3 + 1] = (p1.y * o1 + p2.y * o2) * taper;
        offs[i * 3 + 2] = (p1.z * o1 + p2.z * o2) * taper;
      }
    };
    const w = opts.width ?? 12;
    (opts.over ? this.linesOver : this.lines).add({
      life,
      delay: opts.delay,
      color: opts.color ?? 0xffffff,
      endColor: opts.endColor,
      alpha: opts.alpha ?? 1,
      width: (u) => w * (0.45 + 0.55 * Math.sin(Math.PI * u)),
      profile: 'flat',
      rise: 0.02,
      path: (u, t, out) => {
        const beat = Math.floor((t * life) / flicker);
        if (beat !== struck) {
          struck = beat;
          strike();
        }
        const i = Math.round(u * (n - 1)) * 3;
        out.set(a.x + (b.x - a.x) * u + offs[i], a.y + (b.y - a.y) * u + offs[i + 1], a.z + (b.z - a.z) * u + offs[i + 2]);
      },
    });
  }

  /** A blade's cut across the screen at a point: an arc of light that sweeps and is gone. */
  slash(at: Vec, h: number, radius: number, angle: number, color: number, life = 0.2, width = 16): void {
    const c = new Vector3(at.x, h, at.y);
    const right = this.right.clone();
    const up = this.camUp.clone();
    const sweep = 2.1;
    this.linesOver.add({
      life,
      width: (u, t) => width * Math.sin(Math.PI * u) * (1 - 0.5 * t),
      color: 0xffffff,
      endColor: color,
      profile: 'head',
      rise: 0.04,
      path: (u, t, out) => {
        const a = angle - sweep / 2 + sweep * (u * 0.7 + 0.3 * easeOut(Math.min(1, t * 2.5)));
        const r = radius * (0.85 + 0.15 * t);
        out.copy(c).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r * 0.75);
      },
    });
  }

  /** Wind curling round a point: arcs of air circling an upright axis, `turns` round over the life. */
  private whorl(at: () => { x: number; y: number; z: number }, r: number, h0: number, h1: number, life: number, color = WIND, width = 7, spin = 7): void {
    const a0 = Math.random() * Math.PI * 2;
    const arc = rand(1.4, 2.2);
    const dirn = Math.random() < 0.5 ? 1 : -1;
    const lift = rand(0, 1);
    this.lines.add({
      life,
      width,
      color: 0xffffff,
      endColor: color,
      profile: 'head',
      alpha: 1,
      path: (u, t, out) => {
        const o = at();
        const a = a0 + dirn * (spin * t + arc * u);
        const rr = r * (0.9 + 0.2 * u);
        out.set(o.x + Math.cos(a) * rr, o.y + h0 + (h1 - h0) * (lift * 0.6 + 0.4 * t) + 18 * u, o.z + Math.sin(a) * rr);
      },
    });
  }

  // ---------------------------------------------------------------- spell moments

  /** Any ability landing: a small, sharp pop in the caster's color. */
  impact(at: Vec, h: number, color: number, scale = 1): void {
    this.flash(at, h, 120 * scale, color, 0.18);
    this.flash(at, h, 55 * scale, 0xffffff, 0.12);
    this.sparks(at, h, Math.round(9 * scale), 0xffffff, color, 420 * scale, { size: 22 * scale, life: 0.32 });
  }

  /** An auto-attack landing on a champion. */
  hit(at: Vec, h: number, color: number): void {
    this.flash(at, h, 70, color, 0.14);
    this.sparks(at, h, 5, 0xffffff, color, 320, { size: 16, life: 0.25 });
  }

  /** Sonic Wave connects: a hard ring of sound bursts off the target. */
  sonicHit(at: Vec, h: number, radius: number): void {
    this.flash(at, h, 210, KI_GOLD, 0.24);
    this.flash(at, h, 90, KI_HOT, 0.14);
    this.shock(at, h, radius * 0.6, radius * 2.8, KI_HOT, 0.32);
    this.shock(at, h, radius * 0.5, radius * 2.1, KI_GOLD, 0.4, 0.07, 0.8);
    this.groundRing(at, radius * 0.5, radius * 3.2, KI_GOLD, 0.5);
    this.groundGlow(at, radius * 2, KI_GOLD, 0.45, 0.5);
    this.sparks(at, h, 26, KI_HOT, KI_GOLD, 640, { size: 28, life: 0.42, flat: true });
  }

  /** Resonating Strike lands: the bigger, heavier version, with a column of ki. */
  resonate(at: Vec, h: number, radius: number): void {
    this.flash(at, h, 290, KI_GOLD, 0.28);
    this.flash(at, h, 100, 0xffffff, 0.14);
    for (let k = 0; k < 3; k++) this.shock(at, h, radius * 0.5, radius * (3.2 - 0.6 * k), k === 0 ? 0xffffff : KI_GOLD, 0.4, k * 0.06, 1 - 0.2 * k);
    this.groundRing(at, radius * 0.4, radius * 4, KI_GOLD, 0.55);
    this.groundRing(at, radius * 0.3, radius * 2.4, KI_HOT, 0.4, 0.08);
    this.groundGlow(at, radius * 2.6, KI_GOLD, 0.55, 0.6);
    this.pillar(at, radius * 0.9, h * 3.2, KI_GOLD, 0.42);
    this.sparks(at, h, 44, KI_HOT, KI_GOLD, 820, { size: 32, life: 0.5, flat: true });
  }

  /** Flash or a blink spell: a pop where you left and where you land. */
  blink(from: Vec, to: Vec, h: number, flash: boolean): void {
    if (flash) {
      for (const p of [from, to]) {
        this.flash(p, h, 200, 0xfff2b0, 0.22);
        this.sparks(p, h, 12, 0xffffff, 0xf2d16b, 360, { size: 20, life: 0.32 });
      }
      this.groundRing(to, 30, 130, 0xf2d16b, 0.35);
      return;
    }
    // Arcane Shift: an implosion of gold on the spot it leaves...
    this.flash(from, h, 230, SHIFT_GOLD, 0.24);
    this.groundRing(from, 140, 20, SHIFT_GOLD, 0.3);
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = rand(-0.5, 0.9);
      const r = rand(70, 120);
      const life = rand(0.18, 0.28);
      const dx = Math.cos(a) * Math.cos(el) * r;
      const dy = Math.sin(a) * Math.cos(el) * r;
      const dh = Math.sin(el) * r;
      this.spawn('over', { at: { x: from.x + dx, y: from.y + dy }, h: h + dh, vx: -dx / life, vy: -dy / life, vh: -dh / life, life, size: rand(18, 28), endSize: 0.5, color: i % 2 ? SHIFT_CYAN : SHIFT_GOLD, endColor: 0xffffff, shape: i % 3 ? Shape.Mote : Shape.Star, rise: 0.3 });
    }
    // ...a wake of sparkles along the path...
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const n = Math.min(40, Math.round(d / 18));
    for (let i = 0; i < n; i++) {
      const k = i / Math.max(1, n - 1);
      const p = { x: from.x + (to.x - from.x) * k + rand(-14, 14), y: from.y + (to.y - from.y) * k + rand(-14, 14) };
      this.spawn('glow', { at: p, h: h + rand(-30, 30), vh: rand(20, 70), life: rand(0.35, 0.6), size: rand(18, 34), endSize: 0.2, color: i % 3 ? SHIFT_GOLD : SHIFT_CYAN, endColor: SHIFT_CYAN, shape: i % 4 ? Shape.Mote : Shape.Star, rise: 0.05 + 0.25 * k });
    }
    // ...and a burst where it arrives.
    this.flash(to, h, 300, SHIFT_GOLD, 0.26);
    this.flash(to, h, 120, 0xffffff, 0.15);
    this.shock(to, h, 30, 170, SHIFT_GOLD, 0.32);
    this.groundRing(to, 30, 190, SHIFT_CYAN, 0.42);
    this.pillar(to, 55, 320, SHIFT_GOLD, 0.32);
    this.sparks(to, h, 20, 0xffffff, SHIFT_GOLD, 520, { size: 24, life: 0.4 });
  }

  /** Rune Orb lands on a champion: a splash of gold as the mark takes hold. */
  fluxHit(at: Vec, h: number, radius: number): void {
    this.flash(at, h, 230, FLUX_GOLD, 0.24);
    this.flash(at, h, 90, FLUX_CORE, 0.14);
    this.shock(at, h, radius * 0.5, radius * 2.4, FLUX_ORANGE, 0.34);
    this.groundRing(at, radius * 0.5, radius * 2.6, FLUX_GOLD, 0.42);
    this.sparks(at, h, 18, FLUX_CORE, FLUX_ORANGE, 460, { size: 24, life: 0.38 });
  }

  /** The mark detonates: gold arcana bursts out of the target. */
  fluxBurst(at: Vec, h: number, radius: number): void {
    this.flash(at, h, 320, FLUX_GOLD, 0.28);
    this.flash(at, h, 130, 0xffffff, 0.15);
    this.shock(at, h, radius * 0.6, radius * 3.2, FLUX_CORE, 0.34);
    this.shock(at, h, radius * 0.5, radius * 2.4, FLUX_ORANGE, 0.42, 0.06, 0.85);
    this.groundRing(at, radius * 0.4, radius * 3.4, FLUX_GOLD, 0.5);
    this.groundGlow(at, radius * 2.4, FLUX_ORANGE, 0.5, 0.55);
    this.sparks(at, h, 34, FLUX_CORE, FLUX_ORANGE, 620, { size: 28, life: 0.48, up: 120 });
  }

  /** Something gets stunned: a crack of light at the head. */
  stunBurst(at: Vec, headH: number): void {
    this.flash(at, headH, 170, STUN_COLOR, 0.22);
    this.shock(at, headH, 20, 110, STUN_COLOR, 0.3);
    this.sparks(at, headH, 14, 0xffffff, STUN_COLOR, 380, { size: 24, life: 0.38, shape: Shape.Star, up: 120 });
  }

  /** Ignite: a lick of flame from the caster, a bloom of fire on the target. */
  ignite(from: Vec, to: Vec, h: number): void {
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const n = Math.min(30, Math.round(d / 22));
    for (let i = 0; i < n; i++) {
      const k = i / Math.max(1, n - 1);
      const p = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
      this.spawn('glow', { at: p, h: h * (0.7 + 0.3 * Math.sin(Math.PI * k)), vh: rand(40, 120), life: rand(0.18, 0.3) + 0.15 * k, size: rand(26, 40), endSize: 0.3, color: FIRE_HOT, endColor: FIRE_DEEP, shape: Shape.Flame, rise: 0.05 + 0.5 * k });
    }
    this.flash(to, h, 240, FIRE, 0.28);
    this.groundGlow(to, 150, FIRE, 0.6, 0.65);
    this.groundRing(to, 40, 170, FIRE_HOT, 0.4);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const v = rand(140, 260);
      this.spawn('over', { at: to, h: h * 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vh: rand(160, 320), life: rand(0.35, 0.55), size: rand(36, 54), endSize: 0.25, color: FIRE_HOT, endColor: FIRE_DEEP, shape: Shape.Flame, drag: 4, gravity: -60 });
    }
  }

  /** Exhaust: a wisp of dark power, and a heavy cloud pressed down onto the target. */
  exhaust(from: Vec, to: Vec, h: number, headH: number, radius: number): void {
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const n = Math.min(24, Math.round(d / 26));
    for (let i = 0; i < n; i++) {
      const k = i / Math.max(1, n - 1);
      const p = { x: from.x + (to.x - from.x) * k + rand(-10, 10), y: from.y + (to.y - from.y) * k + rand(-10, 10) };
      this.spawn('smoke', { at: p, h: h * (0.8 + 0.4 * Math.sin(Math.PI * k)), vh: rand(-20, 20), life: rand(0.3, 0.45) + 0.2 * k, size: rand(40, 60), endSize: 1.4, color: EXHAUST_DARK, alpha: 0.6, shape: Shape.Puff, rise: 0.1 });
    }
    // The weight lands: a ring closing in from above, dark smoke and dull sparks falling.
    this.shock(to, headH + 20, radius * 2.6, radius * 0.9, EXHAUST_OCHRE, 0.38, 0, 0.9);
    this.groundRing(to, radius * 2.8, radius * 0.9, EXHAUST_OCHRE, 0.45, 0.05);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(10, radius);
      this.spawn('smoke', { at: { x: to.x + Math.cos(a) * r, y: to.y + Math.sin(a) * r }, h: headH + rand(0, 50), vx: Math.cos(a) * 60, vy: Math.sin(a) * 60, vh: rand(-160, -80), life: rand(0.5, 0.8), size: rand(60, 90), endSize: 1.5, color: EXHAUST_DARK, alpha: 0.7, shape: Shape.Puff, drag: 2 });
    }
    this.sparks(to, headH, 12, EXHAUST_OCHRE, 0x5a3b40, 240, { size: 20, life: 0.5, up: -200 });
  }

  /** Heal: a lift of green light. */
  heal(at: Vec, h: number): void {
    this.groundRing(at, 30, 160, 0x46d36b, 0.5);
    this.pillar(at, 70, h * 1.8, 0x46d36b, 0.5);
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(10, 70);
      this.spawn('glow', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: rand(10, h), vh: rand(80, 180), life: rand(0.5, 0.8), size: rand(16, 28), endSize: 0.4, color: 0xb4ffc4, endColor: 0x46d36b, shape: i % 3 ? Shape.Mote : Shape.Star });
    }
  }

  /** Barrier: a bubble of light snaps up around the body. */
  barrier(at: Vec, h: number): void {
    this.shock(at, h * 0.55, 60, 150, 0xe8dcb0, 0.4);
    this.flash(at, h * 0.55, 220, 0xe8dcb0, 0.3);
  }

  /** An area spell going off on the ground: a ring the size of what it hit, and a flare. */
  burst(at: Vec, radius: number, color: number): void {
    this.hitRing(at, radius, color, 0.4, 0.65);
    this.groundGlow(at, radius, color, 0.45, 0.5);
    this.flash(at, 30, radius * 1.4, color, 0.25);
    this.sparks(at, 40, Math.round(10 + radius / 20), 0xffffff, color, 260 + radius, { size: 26, life: 0.45, up: 160 });
  }

  /** A spell leaving the caster's hands: a flash ahead of them and a short spray along the aim. */
  muzzle(at: Vec, dir: Vec, h: number, color: number, scale = 1): void {
    const tip = { x: at.x + dir.x * 55, y: at.y + dir.y * 55 };
    this.flash(tip, h, 150 * scale, color, 0.16);
    this.flash(tip, h, 60 * scale, 0xffffff, 0.1);
    for (let i = 0; i < Math.round(10 * scale); i++) {
      const spread = rand(-0.5, 0.5);
      const c = Math.cos(spread);
      const sn = Math.sin(spread);
      const v = rand(300, 700);
      this.spawn('over', { at: tip, h: h + rand(-8, 8), vx: (dir.x * c - dir.y * sn) * v, vy: (dir.x * sn + dir.y * c) * v, vh: rand(-40, 80), life: rand(0.15, 0.3), size: rand(14, 24) * scale, endSize: 0.2, color: 0xffffff, endColor: color, shape: i % 3 ? Shape.Mote : Shape.Star, drag: 6 });
    }
    for (let i = 0; i < 3; i++) {
      const side = rand(-18, 18) * scale;
      const hh = h + rand(-10, 10);
      const len = rand(110, 170) * scale;
      this.linesOver.add({
        life: 0.14,
        width: 7 * scale,
        color: 0xffffff,
        endColor: color,
        profile: 'head',
        path: (u, t, out) => {
          const d = 20 + 80 * t + len * u;
          out.set(tip.x + dir.x * d - dir.y * side, hh, tip.y + dir.y * d + dir.x * side);
        },
      });
    }
  }

  /** Arcane Bolt connects: a gold star bursts off the target with a ring of light. */
  arcaneHit(at: Vec, h: number): void {
    this.flash(at, h, 240, ARC_GOLD, 0.22);
    this.flash(at, h, 100, 0xffffff, 0.12);
    this.shock(at, h, 30, 160, ARC_LIGHT, 0.3);
    this.groundRing(at, 40, 150, ARC_GOLD, 0.35, 0, 0.55);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rand(-0.25, 0.25);
      const tilt = rand(-0.3, 0.7);
      const d = new Vector3(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt));
      const len = rand(90, 160);
      this.linesOver.add({
        life: rand(0.16, 0.24),
        width: rand(8, 13),
        color: 0xffffff,
        endColor: ARC_GOLD,
        profile: 'head',
        rise: 0.05,
        path: (u, t, out) => {
          const inner = 16 + len * 0.75 * easeOut(t);
          const outer = 16 + len * easeOut(Math.min(1, t * 1.8));
          const r = inner + (outer - inner) * u;
          out.set(at.x + d.x * r, h + d.y * r, at.y + d.z * r);
        },
      });
    }
    this.sparks(at, h, 16, 0xffffff, ARC_GOLD, 480, { size: 22, life: 0.36 });
  }

  /** A missile that ran out of range or hit a wall: it comes apart where it stops. */
  fizzle(at: Vec, h: number, color: number): void {
    this.flash(at, h, 100, color, 0.2);
    for (let i = 0; i < 10; i++) this.spawn('glow', { at, h, vx: rand(-130, 130), vy: rand(-130, 130), vh: rand(20, 130), life: rand(0.25, 0.45), size: rand(12, 20), endSize: 0.2, color: 0xffffff, endColor: color, shape: i % 3 ? Shape.Mote : Shape.Star, drag: 4 });
  }

  /**
   * Steel Tempest's thrust: a lance of wind exactly as long and wide as it hits, out to its
   * tip in a blink with a drill of air wound round it, then thinning away.
   */
  thrust(from: Vec, dir: Vec, range: number, width: number, h: number): void {
    const perp = { x: -dir.y, y: dir.x };
    const along = (d: number, side: number, up: number, out: Vector3) => out.set(from.x + dir.x * d + perp.x * side, up, from.y + dir.y * d + perp.y * side);
    const reach = (t: number) => easeOut(Math.min(1, t / 0.16));
    const sink = (u: number) => settle(h, u);
    const shape = (u: number) => (u < 0.22 ? 0.45 + 0.55 * (u / 0.22) : 1 - Math.pow((u - 0.22) / 0.78, 1.6));
    this.groundLane(from, dir, range, width, WIND, 0.34, 0.6);
    for (const [w, color, end, alpha] of [[width, WIND, WIND_DEEP, 0.8], [width * 0.3, 0xffffff, WIND, 1]] as const) {
      this.lines.add({
        life: 0.3,
        width: (u, t) => w * shape(u) * (1 - 0.6 * t),
        color,
        endColor: end,
        alpha,
        profile: 'flat',
        rise: 0.03,
        path: (u, t, out) => along(30 + (range - 30) * u * reach(t), 0, sink(u), out),
      });
    }
    // The drill: two strands of air spiraling round the lance, racing to its tip.
    for (let k = 0; k < 2; k++) {
      this.lines.add({
        life: 0.3,
        width: 8,
        color: 0xffffff,
        endColor: WIND,
        profile: 'head',
        rise: 0.03,
        path: (u, t, out) => {
          const d = 30 + (range - 30) * u * reach(t);
          const a = k * Math.PI + (d / 70) * Math.PI - t * 26;
          const r = width * 0.5 * shape(u);
          along(d, Math.cos(a) * r, Math.max(4, sink(u) + Math.sin(a) * r), out);
        },
      });
    }
    // Wind racing alongside.
    for (let i = 0; i < 7; i++) {
      const side = rand(-0.5, 0.5) * width;
      const up = rand(LOW * 0.4, LOW * 2);
      const len = rand(110, 190);
      const d0 = rand(0, range * 0.45);
      this.lines.add({ life: rand(0.2, 0.3), delay: rand(0, 0.05), width: rand(4, 7), color: 0xffffff, endColor: WIND, profile: 'head', path: (u, t, out) => along(Math.min(range, d0 + range * 0.6 * t + len * u), side, up, out) });
    }
    const tip = { x: from.x + dir.x * range, y: from.y + dir.y * range };
    this.shock(tip, LOW, 20, width * 0.6, WIND, 0.25, 0.05, 0.6);
    this.flash({ x: from.x + dir.x * 70, y: from.y + dir.y * 70 }, h, 120, WIND, 0.12);
  }

  /** A wind blade connects: two crossed cuts over the target and a gust of air. */
  windHit(at: Vec, h: number): void {
    this.flash(at, h, 170, WIND, 0.18);
    this.flash(at, h, 70, 0xffffff, 0.1);
    const a = rand(0, Math.PI);
    this.slash(at, h, 70, a, WIND, 0.2, 16);
    this.slash(at, h, 62, a + Math.PI / 2 + rand(-0.3, 0.3), WIND_DEEP, 0.22, 12);
    this.sparks(at, h, 10, 0xffffff, WIND, 380, { size: 18, life: 0.3 });
  }

  /** The whirlwind leaves: a gust at the swordsman's feet, air curling up round him. */
  gust(at: Vec, h: number): void {
    this.groundRing(at, 40, 110, WIND, 0.4, 0, 0.8); // no wider than he is: it hits nobody
    this.shock(at, h * 0.5, 40, 170, WIND, 0.3, 0, 0.7);
    const o = p3(at, 0);
    for (let i = 0; i < 6; i++) this.whorl(() => o, rand(55, 85), h * 0.1, h * 1.1, rand(0.35, 0.5), WIND, 8, 9);
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawn('smoke', { at: { x: at.x + Math.cos(a) * 40, y: at.y + Math.sin(a) * 40 }, h: 12, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, life: rand(0.5, 0.8), size: rand(50, 70), endSize: 2, color: 0xc9d3d8, alpha: 0.35, shape: Shape.Puff, drag: 3, rise: 0.1 });
    }
  }

  /** A missile breaks on a wind wall: a burst of air where it struck. */
  windBlock(at: Vec, h: number): void {
    this.flash(at, h, 150, WIND, 0.2);
    this.flash(at, h, 60, 0xffffff, 0.12);
    this.shock(at, h, 20, 100, WIND, 0.3);
    const o = p3(at, 0);
    for (let i = 0; i < 3; i++) this.whorl(() => o, rand(30, 50), h - 30, h + 30, 0.3, WIND, 6, 12);
    this.sparks(at, h, 10, 0xffffff, WIND, 300, { size: 16, life: 0.3 });
  }

  /**
   * Arcanopulse fires: a beam as wide as it hits from the hands to the end of the lane,
   * lightning crawling along it, the lane scorched blue under it.
   */
  beam(from: Vec, dir: Vec, range: number, width: number, h: number): void {
    const start = { x: from.x + dir.x * 45, y: from.y + dir.y * 45 };
    const end = { x: from.x + dir.x * range, y: from.y + dir.y * range };
    const endH = LOW;
    const along = (u: number, out: Vector3) => out.set(start.x + (end.x - start.x) * u, settle(h, u * 2), start.y + (end.y - start.y) * u);
    this.groundLane(from, dir, range, width, ARCANE, 0.65, 0.85);
    this.groundLane(from, dir, range, width * 0.35, ARCANE_LIGHT, 0.4, 0.8);
    this.lines.add({ life: 0.45, width: (_u, t) => width * (1 - 0.75 * t), color: ARCANE, endColor: ARCANE_DEEP, alpha: 0.95, profile: 'flat', rise: 0.03, path: (u, _t, out) => along(u, out) });
    this.lines.add({ life: 0.34, width: (_u, t) => width * 0.36 * (1 - 0.85 * t), color: 0xffffff, endColor: ARCANE_LIGHT, profile: 'flat', rise: 0.03, path: (u, _t, out) => along(u, out) });
    for (let i = 0; i < 3; i++) {
      this.lightning(p3(start, LOW * 2), p3(end, endH), { life: 0.3 + i * 0.06, width: 11 - i * 2, color: 0xffffff, endColor: ARCANE, amp: 24 + i * 12, flicker: 0.035 });
    }
    this.flash(start, h, 230, ARCANE, 0.26);
    this.flash(start, h, 90, 0xffffff, 0.14);
    this.flash(end, endH, 210, ARCANE, 0.3);
    this.shock(end, endH, 30, width * 0.7, ARCANE_LIGHT, 0.35);
    for (let i = 0; i < 28; i++) {
      const u = Math.random();
      this.spawn('glow', { at: { x: start.x + (end.x - start.x) * u, y: start.y + (end.y - start.y) * u }, h: settle(h, u * 2), vx: rand(-70, 70), vy: rand(-70, 70), vh: rand(40, 220), life: rand(0.3, 0.6), size: rand(12, 22), endSize: 0.2, color: 0xffffff, endColor: ARCANE, shape: i % 3 ? Shape.Mote : Shape.Star, gravity: 220 });
    }
  }

  /** Arcane lightning lands on someone: a blue crack and a few arcs jumping off them. */
  arcZap(at: Vec, h: number, scale = 1): void {
    this.flash(at, h, 160 * scale, ARCANE, 0.2);
    this.flash(at, h, 64 * scale, 0xffffff, 0.12);
    for (let i = 0; i < Math.round(4 * scale); i++) {
      const a = Math.random() * Math.PI * 2;
      const tilt = rand(-0.2, 0.8);
      const len = rand(70, 120) * scale;
      this.lightning(p3(at, h), { x: at.x + Math.cos(a) * Math.cos(tilt) * len, y: h + Math.sin(tilt) * len, z: at.y + Math.sin(a) * Math.cos(tilt) * len }, { life: 0.16, width: 7, amp: 14, flicker: 0.03, over: true, endColor: ARCANE });
    }
    this.sparks(at, h, Math.round(8 * scale), 0xffffff, ARCANE, 360, { size: 18, life: 0.3 });
  }

  /** Static Orb connects: a burst of electricity out of the target, then the stun takes over. */
  shockHit(at: Vec, h: number, radius: number): void {
    this.flash(at, h, 220, ARCANE, 0.22);
    this.flash(at, h, 90, 0xffffff, 0.14);
    this.shock(at, h, radius * 0.5, radius * 2.4, ARCANE_LIGHT, 0.3);
    this.groundRing(at, radius * 0.6, radius * 2.4, ARCANE, 0.4, 0, 0.6);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand(-0.3, 0.3);
      const tilt = rand(-0.3, 0.9);
      const len = rand(110, 180);
      this.lightning(p3(at, h), { x: at.x + Math.cos(a) * Math.cos(tilt) * len, y: Math.max(8, h + Math.sin(tilt) * len), z: at.y + Math.sin(a) * Math.cos(tilt) * len }, { life: 0.22, width: 9, amp: 22, flicker: 0.03, over: true, endColor: ARCANE });
    }
    this.sparks(at, h, 14, 0xffffff, ARCANE, 420, { size: 20, life: 0.34 });
  }

  /** Eye of Destruction lands: lightning out of the sky into the eye, a pillar, a blast across the circle. */
  eyeBurst(at: Vec, radius: number, centerRadius: number): void {
    const c = centerRadius || radius * 0.4;
    this.pillar(at, c, 620, ARCANE_LIGHT, 0.45);
    this.flash(at, 30, radius * 1.7, ARCANE, 0.32);
    this.flash(at, 30, radius * 0.7, 0xffffff, 0.16);
    this.hitRing(at, radius, ARCANE_LIGHT, 0.5);
    this.hitRing(at, c, ARCANE_LIGHT, 0.4, 0.7);
    this.groundGlow(at, radius * 1.05, ARCANE, 0.6, 0.75);
    for (let i = 0; i < 3; i++) {
      const top = { x: at.x + rand(-80, 80), y: 900, z: at.y + rand(-80, 80) };
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * c * 0.6;
      this.lightning(top, { x: at.x + Math.cos(a) * d, y: 0, z: at.y + Math.sin(a) * d }, { life: 0.3, width: 18 - i * 3, amp: 50, flicker: 0.035, delay: i * 0.04, endColor: ARCANE });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rand(-0.3, 0.3);
      this.lightning(p3(at, 8), p3({ x: at.x + Math.cos(a) * radius, y: at.y + Math.sin(a) * radius }, 6), { life: 0.25, width: 8, amp: 24, flicker: 0.035, delay: 0.03, endColor: ARCANE });
    }
    this.sparks(at, 40, 30, 0xffffff, ARCANE, 320 + radius, { size: 24, life: 0.5, up: 200 });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawn('smoke', { at: { x: at.x + Math.cos(a) * c, y: at.y + Math.sin(a) * c }, h: 20, vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, vh: 40, life: rand(0.6, 0.9), size: rand(60, 90), endSize: 1.8, color: 0x2b3550, alpha: 0.4, shape: Shape.Puff, drag: 2.5, rise: 0.1 });
    }
  }

  // ---------------------------------------------------------------- missiles

  /** What a missile sheds as it flies. */
  trail(look: string, at: Vec, h: number, heading: number, dt: number, color: number): void {
    const back = { x: -Math.cos(heading), y: -Math.sin(heading) };
    const count = (rate: number) => Math.floor(rate * dt + Math.random());
    if (look === 'sonic') {
      for (let i = count(110); i > 0; i--) {
        const side = rand(-50, 50);
        const p = { x: at.x - back.y * side, y: at.y + back.x * side };
        this.spawn('glow', { at: p, h: h + rand(-14, 14), vx: back.x * rand(60, 160), vy: back.y * rand(60, 160), vh: rand(-10, 40), life: rand(0.22, 0.38), size: rand(18, 32), endSize: 0.2, color: KI_HOT, endColor: KI_GOLD, shape: i % 3 ? Shape.Mote : Shape.Star, drag: 3 });
      }
    } else if (look === 'bolt') {
      for (let i = count(90); i > 0; i--) {
        this.spawn('glow', { at: { x: at.x + rand(-8, 8), y: at.y + rand(-8, 8) }, h: h + rand(-8, 8), vh: rand(0, 40), life: rand(0.2, 0.35), size: rand(16, 26), endSize: 0.2, color: SHIFT_GOLD, endColor: SHIFT_CYAN, shape: i % 2 ? Shape.Mote : Shape.Star });
      }
    } else if (look === 'orb') {
      // Two strands spiraling off the back of the orb, and soft gold haze behind it.
      const perp = { x: -back.y, y: back.x };
      for (let i = count(120); i > 0; i--) {
        const a = this.time * 16 + (i % 2) * Math.PI + rand(-0.2, 0.2);
        const side = Math.cos(a) * 46;
        const up = Math.sin(a) * 46;
        this.spawn('glow', { at: { x: at.x + perp.x * side, y: at.y + perp.y * side }, h: h + up, vx: back.x * rand(40, 120), vy: back.y * rand(40, 120), life: rand(0.28, 0.45), size: rand(16, 26), endSize: 0.2, color: FLUX_CORE, endColor: FLUX_ORANGE, shape: i % 4 ? Shape.Mote : Shape.Star, drag: 2 });
      }
      for (let i = count(30); i > 0; i--) {
        this.spawn('glow', { at: { x: at.x + rand(-12, 12), y: at.y + rand(-12, 12) }, h: h + rand(-12, 12), vx: back.x * 60, vy: back.y * 60, life: rand(0.2, 0.3), size: rand(70, 100), endSize: 0.5, color: FLUX_GOLD, endColor: FLUX_ORANGE, alpha: 0.35, shape: Shape.Glow });
      }
    } else if (look === 'arcane') {
      // Gold sparks spiraling off the bolt, a few glints, and a haze of gold left in the air.
      const perp = { x: -back.y, y: back.x };
      for (let i = count(130); i > 0; i--) {
        const a = this.time * 22 + (i % 3) * 2.1 + rand(-0.3, 0.3);
        const r = rand(14, 40);
        this.spawn('glow', { at: { x: at.x + perp.x * Math.cos(a) * r + back.x * rand(0, 40), y: at.y + perp.y * Math.cos(a) * r + back.y * rand(0, 40) }, h: h + Math.sin(a) * r, vx: back.x * rand(30, 110), vy: back.y * rand(30, 110), vh: rand(-10, 30), life: rand(0.22, 0.4), size: rand(12, 22), endSize: 0.2, color: 0xffffff, endColor: ARC_GOLD, shape: i % 5 ? Shape.Mote : Shape.Star, drag: 2 });
      }
      for (let i = count(24); i > 0; i--) {
        this.spawn('glow', { at: { x: at.x + back.x * 40, y: at.y + back.y * 40 }, h, vx: back.x * 80, vy: back.y * 80, life: rand(0.16, 0.26), size: rand(80, 110), endSize: 0.6, color: ARC_GOLD, endColor: 0xd9741c, alpha: 0.3, shape: Shape.Glow });
      }
    } else if (look === 'barrage') {
      // Sparks torn off the crescent and its horns, embers left hanging, heat off its nose.
      const perp = { x: -back.y, y: back.x };
      for (let i = count(260); i > 0; i--) {
        const a = rand(-1, 1) * Math.PI * 0.5;
        const horn = Math.random() < 0.45 ? rand(0, 260) : 0;
        const side = horn > 0 ? Math.sign(a) * rand(130, 158) : Math.sin(a) * 150;
        const fwd = horn > 0 ? -horn : Math.cos(a) * 140;
        const v = rand(-500, 500);
        const slow = i % 4 === 0;
        this.spawn('glow', { at: { x: at.x - back.x * fwd + perp.x * side, y: at.y - back.y * fwd + perp.y * side }, h: h + rand(0, 45), vx: -back.x * v + perp.x * rand(-60, 60), vy: -back.y * v + perp.y * rand(-60, 60), vh: rand(10, 170), life: slow ? rand(0.7, 1.3) : rand(0.25, 0.5), size: slow ? rand(16, 28) : rand(20, 40), endSize: 0.2, color: 0xfff0b8, endColor: i % 2 ? 0xffb02e : 0xff7416, shape: i % 5 ? Shape.Mote : Shape.Star, drag: 3, gravity: slow ? 60 : 0 });
      }
      for (let i = count(38); i > 0; i--) {
        const side = rand(-110, 110);
        const fwd = Math.sqrt(Math.max(0, 1 - (side / 150) ** 2)) * 120;
        this.spawn('glow', { at: { x: at.x - back.x * fwd + perp.x * side, y: at.y - back.y * fwd + perp.y * side }, h: h + 10, vx: -back.x * 1300, vy: -back.y * 1300, life: rand(0.12, 0.2), size: rand(120, 180), endSize: 0.7, color: 0xffb640, endColor: 0xff6a14, alpha: 0.24, shape: Shape.Glow });
      }
    } else if (look === 'shock') {
      // Electricity crackling off the orb, and sparks shed behind it.
      for (let i = count(24); i > 0; i--) {
        const a = Math.random() * Math.PI * 2;
        const tilt = rand(-0.8, 0.8);
        const len = rand(35, 60);
        this.lightning(p3(at, h), { x: at.x + Math.cos(a) * Math.cos(tilt) * len, y: h + Math.sin(tilt) * len, z: at.y + Math.sin(a) * Math.cos(tilt) * len }, { life: 0.07, width: 5, amp: 10, flicker: 0.03, endColor: ARCANE });
      }
      for (let i = count(70); i > 0; i--) {
        this.spawn('glow', { at: { x: at.x + rand(-20, 20), y: at.y + rand(-20, 20) }, h: h + rand(-20, 20), vx: back.x * rand(40, 140) + rand(-60, 60), vy: back.y * rand(40, 140) + rand(-60, 60), vh: rand(-30, 60), life: rand(0.18, 0.32), size: rand(12, 20), endSize: 0.2, color: 0xffffff, endColor: ARCANE, shape: i % 4 ? Shape.Mote : Shape.Star, drag: 3 });
      }
    } else if (look === 'tornado') {
      // Dust kicked up at its foot, and air whipping round it.
      for (let i = count(22); i > 0; i--) {
        const a = Math.random() * Math.PI * 2;
        this.spawn('smoke', { at: { x: at.x + Math.cos(a) * 40, y: at.y + Math.sin(a) * 40 }, h: 10, vx: Math.cos(a) * 150 + back.x * 120, vy: Math.sin(a) * 150 + back.y * 120, vh: rand(10, 60), life: rand(0.45, 0.7), size: rand(50, 80), endSize: 1.8, color: 0xc9d3d8, alpha: 0.32, shape: Shape.Puff, drag: 2.5, rise: 0.15 });
      }
      const o = p3(at, 0);
      for (let i = count(18); i > 0; i--) this.whorl(() => o, rand(55, 88), 12, 220, rand(0.16, 0.26), WIND, 7, 16);
    } else if (look === 'skillshot') {
      for (let i = count(40); i > 0; i--) {
        this.spawn('glow', { at: { x: at.x + rand(-10, 10), y: at.y + rand(-10, 10) }, h: h + rand(-10, 10), vh: rand(-10, 30), life: rand(0.16, 0.3), size: rand(18, 30), endSize: 0.2, color: 0xffffff, endColor: color, shape: Shape.Mote });
      }
    }
  }

  // ---------------------------------------------------------------- lasting effects on units

  /**
   * Dresses one unit for this frame: a crown of stars while stunned, frost dragging at a
   * slowed unit's feet, fire on the ignited, a dark weight on the exhausted, ringing ki on
   * Echo Strike's mark. `h` is the model's height, `lift` how far it is off the ground.
   */
  unit(id: number, at: Vec, lift: number, h: number, radius: number, state: UnitFxState | null, dt: number): void {
    let rig = this.rigs.get(id);
    const any = !!state && (state.stunned || state.slowed || state.burning || state.exhausted || state.sonicMarked || state.flux > 0 || !!state.stormReady || !!state.airborne || !!state.charge || !!state.release);
    if (!rig) {
      if (!any) return;
      rig = { root: new Group(), acc: {}, pulse: 0, seen: true };
      this.root.add(rig.root);
      this.rigs.set(id, rig);
    }
    rig.seen = true;
    rig.root.position.set(at.x, lift, at.y);
    const s = state ?? { stunned: false, slowed: false, burning: false, exhausted: false, sonicMarked: false, flux: 0 };
    const time = this.time;
    const emit = (key: string, rate: number, fn: () => void) => {
      rig!.acc[key] = (rig!.acc[key] ?? 0) + rate * dt;
      while (rig!.acc[key] >= 1) {
        rig!.acc[key] -= 1;
        fn();
      }
    };
    const around = (r: number) => {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r;
      return { x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d };
    };

    // Steel Tempest ready (or knocked airborne): a whirlwind wrapped round the body, air
    // racing round it, a swirl at the feet. It gusts out when it first gathers.
    const stormy = !!s.stormReady || !!s.airborne;
    if (stormy) {
      if (!rig.whirl) {
        rig.whirl = new Mesh(this.plane, this.flatMat(this.tex.swirl, WIND));
        rig.whirl.renderOrder = 3;
        rig.root.add(rig.whirl);
      }
      const fade = s.airborne ? 1 : Math.min(1, (s.stormReady ?? 0) / 0.8);
      rig.whirl.visible = true;
      const wr = radius + 45;
      rig.whirl.scale.set(wr * 2, 1, wr * 2);
      rig.whirl.position.y = 4 - lift;
      rig.whirl.rotation.y = -time * 5;
      (rig.whirl.material as MeshBasicMaterial).opacity = 0.55 * fade;
      const root = rig.root.position;
      const centre = () => ({ x: root.x, y: root.y, z: root.z });
      emit('whorl', 26 * fade, () => this.whorl(centre, radius * rand(0.8, 1.15), h * 0.05, h * 0.95, rand(0.4, 0.55), WIND, 11, 8));
      emit('wmote', 12 * fade, () => this.spawn('glow', { at: around(radius), h: lift + rand(10, 40), vh: rand(120, 220), vx: rand(-50, 50), vy: rand(-50, 50), life: rand(0.4, 0.6), size: rand(10, 16), endSize: 0.3, color: 0xffffff, endColor: WIND, shape: Shape.Mote, alpha: fade }));
      if (s.stormReady && !rig.storm) {
        this.shock(at, lift + h * 0.5, radius * 0.6, radius * 2.6, WIND, 0.35);
        this.groundRing(at, radius * 0.5, radius * 2.8, WIND, 0.4, 0, 0.8);
        for (let i = 0; i < 5; i++) this.whorl(centre, radius * rand(0.9, 1.3), h * 0.05, h * 1.1, rand(0.35, 0.5), WIND, 9, 12);
      }
    } else if (rig.whirl) rig.whirl.visible = false;
    rig.storm = !!s.stormReady;

    // Arcanopulse: arcane power gathering between the hands, drawn in from all round,
    // crackling, a rune circle turning underfoot; brighter still once it's let go.
    const gathering = Math.max(s.charge ?? 0, s.release ? 1 : 0);
    if (s.charge || s.release) {
      if (!rig.orb) {
        rig.orb = new Sprite(this.spriteMat(this.tex.glow, ARCANE, true));
        rig.orbCore = new Sprite(this.spriteMat(this.tex.glow, 0xffffff, true));
        rig.chargeSigil = new Mesh(this.plane, this.flatMat(this.tex.sigil, ARCANE));
        rig.chargeSigil.renderOrder = 3;
        rig.root.add(rig.orb, rig.orbCore, rig.chargeSigil);
      }
      rig.orb.visible = rig.orbCore!.visible = rig.chargeSigil!.visible = true;
      const f = s.facing ?? 0;
      const hand = { x: Math.cos(f) * 40, z: Math.sin(f) * 40, y: h * 0.62 };
      const flick = 0.85 + 0.15 * Math.sin(time * 37) * Math.sin(time * 13);
      const boost = s.release ? 1 + 0.6 * s.release : 1;
      rig.orb.position.set(hand.x, hand.y, hand.z);
      rig.orbCore!.position.copy(rig.orb.position);
      rig.orb.scale.setScalar((80 + 120 * gathering) * boost * flick);
      rig.orbCore!.scale.setScalar((26 + 36 * gathering) * boost);
      (rig.orb.material as SpriteMaterial).opacity = 0.75 + 0.25 * gathering;
      const sr = radius + 50 + 20 * gathering;
      rig.chargeSigil!.scale.set(sr * 2, 1, sr * 2);
      rig.chargeSigil!.position.y = 4 - lift;
      rig.chargeSigil!.rotation.y = time * (1.5 + 3 * gathering);
      (rig.chargeSigil!.material as MeshBasicMaterial).opacity = 0.35 + 0.5 * gathering;
      const hp = { x: at.x + hand.x, y: at.y + hand.z };
      const hh = lift + hand.y;
      emit('pull', 30 + 50 * gathering, () => {
        const a = Math.random() * Math.PI * 2;
        const tilt = rand(-0.5, 0.9);
        const r = rand(110, 170);
        const dx = Math.cos(a) * Math.cos(tilt);
        const dz = Math.sin(a) * Math.cos(tilt);
        const dy = Math.sin(tilt);
        const life = rand(0.28, 0.4);
        this.spawn('glow', { at: { x: hp.x + dx * r, y: hp.y + dz * r }, h: hh + dy * r, vx: (-dx * r) / life, vy: (-dz * r) / life, vh: (-dy * r) / life, life, size: rand(12, 20), endSize: 0.3, color: ARCANE, endColor: 0xffffff, shape: Shape.Mote, rise: 0.3 });
      });
      emit('crackle', 6 + 16 * gathering + (s.release ? 20 : 0), () => {
        const a = Math.random() * Math.PI * 2;
        const tilt = rand(-0.6, 0.9);
        const len = rand(40, 90) * (0.6 + 0.4 * gathering);
        this.lightning(p3(hp, hh), { x: hp.x + Math.cos(a) * Math.cos(tilt) * len, y: hh + Math.sin(tilt) * len, z: hp.y + Math.sin(a) * Math.cos(tilt) * len }, { life: 0.08, width: 5, amp: 10, flicker: 0.03, endColor: ARCANE });
      });
    } else if (rig.orb) rig.orb.visible = rig.orbCore!.visible = rig.chargeSigil!.visible = false;

    // Stun: three stars wheel round over the head above a turning halo.
    if (s.stunned) {
      if (!rig.crown) {
        rig.crown = new Group();
        rig.halo = new Mesh(this.plane, this.flatMat(this.tex.ring, STUN_COLOR));
        rig.halo.scale.set(130, 1, 130);
        rig.stars = [0, 1, 2].map(() => new Sprite(this.spriteMat(this.tex.star, 0xfff0a0, true)));
        rig.crown.add(rig.halo, ...rig.stars);
        rig.root.add(rig.crown);
      }
      rig.crown.visible = true;
      rig.crown.position.y = h + 26;
      (rig.halo!.material as MeshBasicMaterial).opacity = 0.75 + 0.2 * Math.sin(time * 9);
      rig.halo!.rotation.y = time * 2;
      rig.stars!.forEach((st, i) => {
        const a = time * 5 + (i * Math.PI * 2) / 3;
        st.position.set(Math.cos(a) * 54, 8 * Math.sin(time * 7 + i * 2), Math.sin(a) * 54);
        st.scale.setScalar(64 + 10 * Math.sin(time * 11 + i));
      });
      emit('stun', 7, () => this.spawn('glow', { at: around(44), h: lift + h + 26, vh: rand(10, 50), life: 0.4, size: 14, endSize: 0.2, color: 0xffffff, endColor: STUN_COLOR, shape: Shape.Star }));
    } else if (rig.crown) rig.crown.visible = false;

    // Echo Strike's mark: a ring of ki turning round the chest, a sigil on the floor, and pulses ringing out.
    if (s.sonicMarked) {
      if (!rig.markRing) {
        rig.markRing = new Mesh(this.plane, this.flatMat(this.tex.ring, KI_GOLD));
        rig.markSigil = new Mesh(this.plane, this.flatMat(this.tex.sigil, KI_GOLD));
        rig.markSigil.renderOrder = 3;
        rig.root.add(rig.markRing, rig.markSigil);
      }
      rig.markRing.visible = rig.markSigil!.visible = true;
      const beat = 0.5 + 0.5 * Math.sin(time * 10);
      const rr = radius * 2 + 24 + 6 * beat;
      rig.markRing.scale.set(rr * 2, 1, rr * 2);
      rig.markRing.position.y = h * 0.5;
      rig.markRing.rotation.y = time * 3;
      (rig.markRing.material as MeshBasicMaterial).opacity = 0.45 + 0.3 * beat;
      const sr = radius + 46;
      rig.markSigil!.scale.set(sr * 2, 1, sr * 2);
      rig.markSigil!.position.y = 4 - lift;
      rig.markSigil!.rotation.y = -time * 1.5;
      (rig.markSigil!.material as MeshBasicMaterial).opacity = 0.65 + 0.25 * beat;
      rig.pulse -= dt;
      if (rig.pulse <= 0) {
        rig.pulse = 0.42;
        this.shock(at, lift + h * 0.5, radius, radius * 2.6, KI_GOLD, 0.4, 0, 0.55);
      }
      emit('mark', 14, () => this.spawn('glow', { at: around(radius * 1.2), h: lift + rand(10, h), vh: rand(60, 140), life: rand(0.45, 0.7), size: rand(14, 22), endSize: 0.2, color: KI_HOT, endColor: KI_GOLD, shape: Shape.Mote }));
    } else if (rig.markRing) rig.markRing.visible = rig.markSigil!.visible = false;

    // Rune Orb's mark: a glowing gold orb pinned on the chest in a turning circle of runes,
    // two sparks orbiting it, a gold ring on the floor. It fades out as the mark runs out.
    if (s.flux > 0) {
      if (!rig.flux) {
        rig.flux = new Group();
        rig.fluxRunes = new Sprite(this.spriteMat(this.tex.sigil, FLUX_GOLD, false));
        rig.fluxOrb = new Sprite(this.spriteMat(this.tex.glow, FLUX_GOLD, false));
        rig.fluxCore = new Sprite(this.spriteMat(this.tex.glow, FLUX_CORE, false));
        rig.fluxMotes = [0, 1].map(() => new Sprite(this.spriteMat(this.tex.star, FLUX_CORE, false)));
        for (const sp of [rig.fluxRunes, rig.fluxOrb, rig.fluxCore, ...rig.fluxMotes]) sp.renderOrder = 9;
        rig.fluxRing = new Mesh(this.plane, this.flatMat(this.tex.ring, FLUX_GOLD));
        rig.fluxRing.renderOrder = 3;
        rig.flux.add(rig.fluxRunes, rig.fluxOrb, rig.fluxCore, ...rig.fluxMotes);
        rig.root.add(rig.flux, rig.fluxRing);
      }
      rig.flux.visible = rig.fluxRing!.visible = true;
      const fade = Math.min(1, s.flux / 0.5);
      const beat = 0.5 + 0.5 * Math.sin(time * 8);
      rig.flux.position.y = h * 0.62;
      rig.fluxRunes!.scale.setScalar(118 + 8 * beat);
      (rig.fluxRunes!.material as SpriteMaterial).rotation = time * 1.8;
      (rig.fluxRunes!.material as SpriteMaterial).opacity = 0.85 * fade;
      rig.fluxOrb!.scale.setScalar((80 + 14 * beat) * (0.6 + 0.4 * fade));
      (rig.fluxOrb!.material as SpriteMaterial).opacity = 0.95 * fade;
      rig.fluxCore!.scale.setScalar(34 + 6 * beat);
      (rig.fluxCore!.material as SpriteMaterial).opacity = fade;
      rig.fluxMotes!.forEach((m, i) => {
        const a = time * 6 + i * Math.PI;
        m.position.set(Math.cos(a) * 44, Math.sin(a) * 18, Math.sin(a) * 44);
        m.scale.setScalar(30);
        (m.material as SpriteMaterial).opacity = fade;
      });
      const rr = radius + 30;
      rig.fluxRing!.scale.set(rr * 2, 1, rr * 2);
      rig.fluxRing!.position.y = 4 - lift;
      (rig.fluxRing!.material as MeshBasicMaterial).opacity = (0.45 + 0.25 * beat) * fade;
      emit('flux', 10, () => this.spawn('glow', { at: around(radius * 0.5), h: lift + h * 0.62, vh: rand(30, 90), vx: rand(-40, 40), vy: rand(-40, 40), life: rand(0.35, 0.55), size: rand(12, 20), endSize: 0.2, color: FLUX_CORE, endColor: FLUX_ORANGE, alpha: fade, shape: Shape.Mote }));
    } else if (rig.flux) rig.flux.visible = rig.fluxRing!.visible = false;

    // Ignite: flames climbing the body, embers flying off, smoke above, a hot glow below.
    if (s.burning) {
      if (!rig.burnGlow) {
        rig.burnGlow = new Mesh(this.plane, this.flatMat(this.tex.glow, FIRE));
        rig.burnGlow.renderOrder = 3;
        rig.heat = new Sprite(this.spriteMat(this.tex.glow, FIRE, false));
        rig.heat.renderOrder = 9;
        rig.root.add(rig.burnGlow, rig.heat);
      }
      rig.burnGlow.visible = rig.heat!.visible = true;
      const flicker = 0.75 + 0.25 * Math.sin(time * 23) * Math.sin(time * 7.3);
      rig.burnGlow.scale.set(radius * 4.6, 1, radius * 4.6);
      rig.burnGlow.position.y = 3 - lift;
      (rig.burnGlow.material as MeshBasicMaterial).opacity = 0.75 * flicker;
      // The body glows with heat, a little: it tints, it doesn't hide.
      rig.heat!.position.y = h * 0.5;
      rig.heat!.scale.set(radius * 3.2, h * 1.5, 1);
      (rig.heat!.material as SpriteMaterial).opacity = 0.32 * flicker;
      emit('flame', 85, () => this.spawn('glow', { at: around(radius * 0.75), h: lift + rand(0.05, 0.7) * h, vx: rand(-20, 20), vy: rand(-20, 20), vh: rand(100, 190), life: rand(0.35, 0.6), size: rand(46, 78), endSize: 0.25, color: FIRE_HOT, endColor: FIRE_DEEP, shape: Shape.Flame, rise: 0.15 }));
      emit('ember', 14, () => this.spawn('glow', { at: around(radius * 0.8), h: lift + rand(0.3, 0.9) * h, vx: rand(-60, 60), vy: rand(-60, 60), vh: rand(160, 280), life: rand(0.5, 0.8), size: rand(8, 13), endSize: 0.4, color: 0xffd27a, endColor: FIRE, shape: Shape.Mote, drag: 1.5 }));
      emit('fsmoke', 7, () => this.spawn('smoke', { at: around(radius * 0.5), h: lift + h * rand(0.8, 1.05), vh: rand(60, 110), life: rand(0.8, 1.2), size: rand(40, 60), endSize: 1.8, color: 0x2a2220, alpha: 0.32, shape: Shape.Puff, rise: 0.25 }));
    } else if (rig.burnGlow) rig.burnGlow.visible = rig.heat!.visible = false;

    // Exhaust: a dark cloud on head and shoulders, dull motes and chevrons sinking, a dark ring below.
    if (s.exhausted) {
      if (!rig.exhaustDark) {
        rig.exhaustDark = new Mesh(this.plane, this.flatMat(this.tex.glow, EXHAUST_DARK, NormalBlending));
        rig.exhaustRing = new Mesh(this.plane, this.flatMat(this.tex.sigil, EXHAUST_OCHRE));
        rig.exhaustDark.renderOrder = 2;
        rig.exhaustRing.renderOrder = 3;
        rig.root.add(rig.exhaustDark, rig.exhaustRing);
      }
      rig.exhaustDark.visible = rig.exhaustRing!.visible = true;
      rig.exhaustDark.scale.set(radius * 5, 1, radius * 5);
      rig.exhaustDark.position.y = 2 - lift;
      (rig.exhaustDark.material as MeshBasicMaterial).opacity = 0.75;
      const er = radius + 34;
      rig.exhaustRing!.scale.set(er * 2, 1, er * 2);
      rig.exhaustRing!.position.y = 4 - lift;
      rig.exhaustRing!.rotation.y = time * 0.8;
      (rig.exhaustRing!.material as MeshBasicMaterial).opacity = 0.75 + 0.15 * Math.sin(time * 4);
      emit('xsmoke', 22, () => {
        const a = Math.random() * Math.PI * 2;
        const r = rand(radius * 0.3, radius * 1.1);
        this.spawn('smoke', { at: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }, h: lift + h * rand(0.75, 1.1), vx: -Math.sin(a) * 50, vy: Math.cos(a) * 50, vh: rand(-50, -15), life: rand(0.8, 1.2), size: rand(70, 100), endSize: 1.4, color: EXHAUST_DARK, alpha: 0.62, shape: Shape.Puff, rise: 0.3 });
      });
      emit('xmote', 12, () => this.spawn('glow', { at: around(radius * 1.1), h: lift + h * rand(0.6, 1.1), vh: rand(-140, -70), life: rand(0.5, 0.8), size: rand(10, 16), endSize: 0.5, color: EXHAUST_OCHRE, endColor: 0x5a3b40, shape: Shape.Mote }));
      emit('xchev', 4, () => this.spawn('glow', { at: around(radius * 0.9), h: lift + h * 1.05, vh: -110, life: 0.75, size: 40, endSize: 0.8, color: 0xffd08a, endColor: EXHAUST_OCHRE, shape: Shape.Chevron, rot: 0, rise: 0.2 }));
    } else if (rig.exhaustDark) rig.exhaustDark.visible = rig.exhaustRing!.visible = false;

    // Slow (unless the exhaust already says it): a cold swirl at the feet, motes and chevrons sinking.
    if (s.slowed && !s.exhausted) {
      if (!rig.swirl) {
        rig.swirl = new Mesh(this.plane, this.flatMat(this.tex.swirl, SLOW_COLOR));
        rig.swirl.renderOrder = 3;
        rig.root.add(rig.swirl);
      }
      rig.swirl.visible = true;
      const sw = radius * 1.5 + 38;
      rig.swirl.scale.set(sw * 2, 1, sw * 2);
      rig.swirl.position.y = 4 - lift;
      rig.swirl.rotation.y = time * 2.4;
      (rig.swirl.material as MeshBasicMaterial).opacity = 0.5;
      emit('slow', 20, () => this.spawn('glow', { at: around(radius * 0.85), h: lift + h * rand(0.35, 0.8), vh: rand(-130, -70), life: rand(0.45, 0.7), size: rand(9, 15), endSize: 0.4, color: 0xe6f7ff, endColor: SLOW_COLOR, shape: i3() }));
      emit('schev', 4.5, () => this.spawn('glow', { at: around(radius * 0.7), h: lift + h * 0.85, vh: -100, life: 0.7, size: 32, endSize: 0.7, color: 0xe6f7ff, endColor: SLOW_COLOR, shape: Shape.Chevron, rot: 0, rise: 0.2 }));
    } else if (rig.swirl) rig.swirl.visible = false;
  }

  /**
   * Dresses delayed blasts on their way down: a rune circle turning on the spot, the eye at its
   * heart, a shaft of light descending, power drawn in, all brightening until it lands.
   */
  zones(list: readonly ZoneFx[], dt: number): void {
    for (const z of list) {
      let rig = this.zoneRigs.get(z.id);
      if (!rig) {
        const root = new Group();
        const sigil = new Mesh(this.plane, this.flatMat(this.tex.sigil, ARCANE));
        const inner = new Mesh(this.plane, this.flatMat(this.tex.ring, ARCANE_LIGHT));
        const column = new Mesh(this.column, new MeshBasicMaterial({ map: this.tex.column, color: ARCANE_LIGHT, blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, side: DoubleSide }));
        sigil.renderOrder = inner.renderOrder = 3;
        column.renderOrder = 7;
        root.add(sigil, inner, column);
        this.root.add(root);
        rig = { root, sigil, inner, column, acc: 0, seen: true };
        this.zoneRigs.set(z.id, rig);
      }
      rig.seen = true;
      const k = clamp01(z.k);
      rig.root.position.set(z.pos.x, 0, z.pos.y);
      rig.sigil.position.y = 5;
      rig.sigil.scale.set(z.radius * 2.1, 1, z.radius * 2.1);
      rig.sigil.rotation.y = this.time * (0.8 + 2 * k);
      (rig.sigil.material as MeshBasicMaterial).opacity = 0.35 + 0.55 * k;
      const c = z.centerRadius || z.radius * 0.4;
      const beat = 0.5 + 0.5 * Math.sin(this.time * 18);
      rig.inner.position.y = 6;
      rig.inner.scale.setScalar(1);
      rig.inner.scale.set(c * 2 * (1.5 - 0.5 * k), 1, c * 2 * (1.5 - 0.5 * k));
      (rig.inner.material as MeshBasicMaterial).opacity = (0.35 + 0.5 * k) * (0.75 + 0.25 * beat);
      rig.column.scale.set(c * (0.25 + 0.45 * k), 1100, c * (0.25 + 0.45 * k));
      (rig.column.material as MeshBasicMaterial).opacity = 0.08 + 0.45 * k * k;
      rig.acc += (30 + 60 * k) * dt;
      while (rig.acc >= 1) {
        rig.acc -= 1;
        const a = Math.random() * Math.PI * 2;
        const life = rand(0.3, 0.45);
        const r = z.radius * rand(0.8, 1);
        this.spawn('glow', { at: { x: z.pos.x + Math.cos(a) * r, y: z.pos.y + Math.sin(a) * r }, h: rand(8, 30), vx: (-Math.cos(a) * r) / life, vy: (-Math.sin(a) * r) / life, vh: rand(20, 90), life, size: rand(12, 20), endSize: 0.4, color: ARCANE, endColor: 0xffffff, shape: Shape.Mote, rise: 0.3 });
      }
    }
    for (const [id, rig] of this.zoneRigs) {
      if (rig.seen) {
        rig.seen = false;
        continue;
      }
      this.dropGroup(rig.root);
      this.zoneRigs.delete(id);
    }
  }

  /**
   * Wind walls: three curtains of racing wind, a band of light along the ground, gusts of air
   * flowing along it; it rises out of the ground when raised and thins away as it ends.
   */
  walls(list: readonly WallFx[], dt: number): void {
    for (const w of list) {
      let rig = this.wallRigs.get(w.id);
      const angle = Math.atan2(w.dir.x, w.dir.y);
      const tangent = { x: w.dir.y, y: -w.dir.x };
      if (!rig) {
        const root = new Group();
        const geometry = new PlaneGeometry(w.width, WALL_HEIGHT, 24, 8).translate(0, WALL_HEIGHT / 2, 0);
        const sheets = ([[-20, 0.38, 0.5, 0x9fd0f5], [0, 0.55, -0.38, 0xdff1ff], [20, 0.38, 0.72, 0x9fd0f5]] as const).map(([offset, peak, speed, color]) => {
          const mat = new ShaderMaterial({
            uniforms: {
              uMap: { value: this.tex.streak },
              uTime: { value: this.time },
              uSpeed: { value: speed },
              uRepeat: { value: w.width / 300 },
              uRise: { value: 0 },
              uOpacity: { value: peak },
              uColor: { value: new Vector3(...rgb(color)) },
            },
            vertexShader: WALL_VERTEX,
            fragmentShader: WALL_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            side: DoubleSide,
          });
          const mesh = new Mesh(geometry, mat);
          mesh.position.z = offset;
          mesh.renderOrder = 7;
          root.add(mesh);
          return { mesh, mat, peak };
        });
        const base = new Mesh(this.plane, this.flatMat(this.tex.lane, WIND));
        base.scale.set(w.width * 1.04, 1, 120);
        base.position.y = 4;
        base.renderOrder = 3;
        root.add(base);
        this.root.add(root);
        rig = { root, sheets, base, acc: 0, motes: 0, seen: true };
        this.wallRigs.set(w.id, rig);
        // Raised: a burst of air all along it.
        for (let i = -1; i <= 1; i++) this.flash({ x: w.pos.x + tangent.x * i * w.width * 0.33, y: w.pos.y + tangent.y * i * w.width * 0.33 }, 60, 170, WIND, 0.25);
        this.groundLane({ x: w.pos.x - tangent.x * w.width * 0.55, y: w.pos.y - tangent.y * w.width * 0.55 }, tangent, w.width * 1.1, 220, WIND, 0.45, 0.6);
      }
      rig.seen = true;
      rig.root.position.set(w.pos.x, 0, w.pos.y);
      rig.root.rotation.y = angle;
      const age = w.total - w.remaining;
      const rise = easeOut(clamp01(age / 0.22));
      const fade = clamp01(w.remaining / 0.45);
      for (const sh of rig.sheets) {
        sh.mat.uniforms.uRise.value = rise;
        sh.mat.uniforms.uOpacity.value = sh.peak * fade * (0.9 + 0.1 * Math.sin(this.time * 6 + sh.peak * 9));
      }
      (rig.base.material as MeshBasicMaterial).opacity = 0.55 * fade;
      // Air flowing along the wall, now one way, now the other.
      rig.acc += (w.width / 9) * fade * dt;
      while (rig.acc >= 1) {
        rig.acc -= 1;
        const up = rand(20, WALL_HEIGHT * 0.9) * rise;
        const off = rand(-26, 26);
        const len = rand(110, 190);
        const span = w.width + 200;
        const way = Math.random() < 0.5 ? 1 : -1;
        const wob = rand(0, Math.PI * 2);
        const c = { x: w.pos.x + w.dir.x * off, y: w.pos.y + w.dir.y * off };
        this.lines.add({
          life: rand(0.45, 0.65),
          width: rand(5, 9),
          color: 0xffffff,
          endColor: WIND,
          profile: 'head',
          alpha: 0.85,
          path: (u, t, out) => {
            const d = way * (-span / 2 + span * t + len * u - len / 2);
            const clamped = Math.max(-w.width / 2, Math.min(w.width / 2, d));
            out.set(c.x + tangent.x * clamped, up + 14 * Math.sin(wob + d / 60), c.y + tangent.y * clamped);
          },
        });
      }
      rig.motes += (w.width / 18) * fade * dt;
      while (rig.motes >= 1) {
        rig.motes -= 1;
        const d = rand(-0.5, 0.5) * w.width;
        this.spawn('glow', { at: { x: w.pos.x + tangent.x * d + w.dir.x * rand(-30, 30), y: w.pos.y + tangent.y * d + w.dir.y * rand(-30, 30) }, h: rand(5, 30), vx: tangent.x * rand(-80, 80), vy: tangent.y * rand(-80, 80), vh: rand(120, 260), life: rand(0.5, 0.9), size: rand(10, 18), endSize: 0.3, color: 0xffffff, endColor: WIND, shape: Math.random() < 0.2 ? Shape.Star : Shape.Mote });
      }
    }
    for (const [id, rig] of this.wallRigs) {
      if (rig.seen) {
        rig.seen = false;
        continue;
      }
      rig.sheets[0].mesh.geometry.dispose();
      this.dropGroup(rig.root);
      this.wallRigs.delete(id);
    }
  }

  dropGroup(root: Group): void {
    root.removeFromParent();
    root.traverse((o) => {
      const m = (o as Mesh | Sprite).material as MeshBasicMaterial | SpriteMaterial | ShaderMaterial | undefined;
      m?.dispose();
    });
  }

  /** Drops the dressing of units that are gone or no longer need it; call after unit() for all. */
  sweep(): void {
    for (const [id, rig] of this.rigs) {
      if (rig.seen) {
        rig.seen = false;
        continue;
      }
      rig.root.removeFromParent();
      rig.root.traverse((o) => {
        const m = (o as Mesh | Sprite).material as MeshBasicMaterial | SpriteMaterial | undefined;
        m?.dispose();
      });
      this.rigs.delete(id);
    }
  }

  /** Live particles, for tests and tuning. */
  get particleCount(): number {
    return this.glow.count + this.over.count + this.smoke.count + this.lines.count + this.linesOver.count;
  }
}

/** Points each ribbon bends through: enough for a jagged bolt down a long beam. */
const RIBBON_POINTS = 20;
/** How tall a wind wall stands. */
const WALL_HEIGHT = 270;

/** Mostly motes, now and then a glint. */
function i3(): Shape {
  return Math.random() < 0.25 ? Shape.Star : Shape.Mote;
}
