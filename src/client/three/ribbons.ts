import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  Vector3,
  type Texture,
} from 'three';

/**
 * Ribbons: strips of light that follow a path and always turn their face to the camera,
 * so a thin line keeps its width from the slanted top-down view. Wind lines, lightning,
 * beams and spirals are all ribbons; one layer draws every live one in a single call.
 *
 * Paths are in three's coordinates: (x, height, z), where z is the sim's y.
 */

export interface RibbonSpec {
  life: number;
  /** Writes the point at u (0 = tail, 1 = head) at life fraction t into `out`. */
  path: (u: number, t: number, out: Vector3) => void;
  /** Full width across, constant or along the ribbon and its life. */
  width: number | ((u: number, t: number) => number);
  color: number;
  /** Color it turns to by the end of its life. */
  endColor?: number;
  alpha?: number;
  /** Alpha along the ribbon: 'both' fades at both ends, 'head' is bright at the head and gone at the tail. */
  profile?: 'both' | 'head' | 'flat' | ((u: number, t: number) => number);
  /** Fraction of life spent fading in. */
  rise?: number;
  /** Fraction of life it stays at full strength before it starts to fade (1: never fades). */
  hold?: number;
  /** Seconds before it appears. */
  delay?: number;
}

interface Live {
  spec: RibbonSpec;
  age: number;
  c0: [number, number, number];
  c1: [number, number, number];
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
function lifeAlpha(t: number, rise: number, hold: number): number {
  if (t < rise) return t / rise;
  const from = Math.max(rise, hold);
  if (t <= from || from >= 1) return 1;
  return Math.pow(1 - clamp01((t - from) / (1 - from)), 1.6);
}
/** Vertex colors are read as linear light, so authored (sRGB) hex is decoded first. */
function rgb(hex: number): [number, number, number] {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)];
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, repeat = false): Texture {
  const t = new CanvasTexture(c);
  t.minFilter = LinearFilter;
  t.generateMipmaps = false;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Soft across its height (v), the same all along (u): the cross-section of a line of light. */
export function makeLineTexture(): Texture {
  const [c, g] = canvas(8, 64);
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.35)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.5, 'rgba(255,255,255,1)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 64);
  return finish(c);
}

/** A lane of light on the ground: soft at its sides, quick in at the start, long fade at the far end. */
export function makeLaneTexture(): Texture {
  const [c, g] = canvas(128, 64);
  const across = g.createLinearGradient(0, 0, 0, 64);
  across.addColorStop(0, 'rgba(255,255,255,0)');
  across.addColorStop(0.18, 'rgba(255,255,255,0.7)');
  across.addColorStop(0.5, 'rgba(255,255,255,1)');
  across.addColorStop(0.82, 'rgba(255,255,255,0.7)');
  across.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = across;
  g.fillRect(0, 0, 128, 64);
  // Cut it down toward both ends.
  g.globalCompositeOperation = 'destination-in';
  const along = g.createLinearGradient(0, 0, 128, 0);
  along.addColorStop(0, 'rgba(255,255,255,0)');
  along.addColorStop(0.05, 'rgba(255,255,255,1)');
  along.addColorStop(0.8, 'rgba(255,255,255,1)');
  along.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = along;
  g.fillRect(0, 0, 128, 64);
  return finish(c);
}

/** Wind: soft horizontal streaks of every length, tiling both ways. */
export function makeStreakTexture(): Texture {
  const W = 256;
  const H = 128;
  const [c, g] = canvas(W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const y = rnd() * H;
    const len = 50 + rnd() * 150;
    const x0 = rnd() * W;
    const th = 1.5 + rnd() * 4.5;
    const a = 0.35 + rnd() * 0.65;
    for (const shift of [-W, 0]) {
      const gr = g.createLinearGradient(x0 + shift, 0, x0 + shift + len, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.7, `rgba(255,255,255,${a.toFixed(2)})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      for (const dy of [-H, 0, H]) {
        g.beginPath();
        g.ellipse(x0 + shift + len / 2, y + dy, len / 2, th, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  return finish(c, true);
}

/** Every live ribbon, drawn in one call. `points` is how many points each ribbon bends through. */
export class RibbonLayer {
  readonly mesh: Mesh;
  private readonly live: Live[] = [];
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly uv: Float32Array;
  private readonly geometry = new BufferGeometry();
  private readonly pts: Vector3[];
  private readonly tmp = new Vector3();
  private readonly side = new Vector3();

  constructor(private readonly cap: number, private readonly points: number, map: Texture, depthTest: boolean) {
    const verts = cap * points * 2;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    this.uv = new Float32Array(verts * 2);
    const idx: number[] = [];
    for (let r = 0; r < cap; r++) {
      const base = r * points * 2;
      for (let i = 0; i < points - 1; i++) {
        const a = base + i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('color', new BufferAttribute(this.col, 4));
    this.geometry.setAttribute('uv', new BufferAttribute(this.uv, 2));
    this.geometry.setIndex(idx);
    this.geometry.setDrawRange(0, 0);
    const material = new MeshBasicMaterial({
      map,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = depthTest ? 6 : 8;
    this.pts = Array.from({ length: points }, () => new Vector3());
  }

  add(spec: RibbonSpec): void {
    if (this.live.length >= this.cap) return;
    this.live.push({ spec, age: -(spec.delay ?? 0), c0: rgb(spec.color), c1: rgb(spec.endColor ?? spec.color) });
  }

  /** Steps and rebuilds every ribbon; `view` is the camera's forward direction. */
  update(dt: number, view: Vector3): void {
    const n = this.points;
    let w = 0;
    for (let r = 0; r < this.live.length; r++) {
      const l = this.live[r];
      l.age += dt;
      if (l.age >= l.spec.life) continue;
      this.live[w++] = l;
    }
    this.live.length = w;
    let drawn = 0;
    for (const l of this.live) {
      if (l.age < 0) continue;
      const s = l.spec;
      const t = l.age / s.life;
      for (let i = 0; i < n; i++) s.path(i / (n - 1), t, this.pts[i]);
      const life = (s.alpha ?? 1) * lifeAlpha(t, s.rise ?? 0.15, s.hold ?? 0);
      const base = drawn * n * 2;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        const p = this.pts[i];
        const a = this.pts[Math.max(0, i - 1)];
        const b = this.pts[Math.min(n - 1, i + 1)];
        this.tmp.subVectors(b, a);
        this.side.crossVectors(this.tmp, view);
        const len = this.side.length();
        const width = typeof s.width === 'number' ? s.width : s.width(u, t);
        if (len > 1e-6) this.side.multiplyScalar(width / 2 / len);
        else this.side.set(0, 0, 0);
        const v = base + i * 2;
        this.pos[v * 3] = p.x + this.side.x;
        this.pos[v * 3 + 1] = p.y + this.side.y;
        this.pos[v * 3 + 2] = p.z + this.side.z;
        this.pos[v * 3 + 3] = p.x - this.side.x;
        this.pos[v * 3 + 4] = p.y - this.side.y;
        this.pos[v * 3 + 5] = p.z - this.side.z;
        const along = typeof s.profile === 'function' ? s.profile(u, t) : s.profile === 'head' ? Math.pow(u, 1.4) : s.profile === 'flat' ? 1 : Math.sin(Math.PI * u);
        const alpha = life * along;
        for (let k = 0; k < 2; k++) {
          const c = (v + k) * 4;
          for (let ch = 0; ch < 3; ch++) this.col[c + ch] = l.c0[ch] + (l.c1[ch] - l.c0[ch]) * t;
          this.col[c + 3] = alpha;
          this.uv[(v + k) * 2] = u;
          this.uv[(v + k) * 2 + 1] = k;
        }
      }
      drawn++;
    }
    this.geometry.setDrawRange(0, drawn * (n - 1) * 6);
    for (const name of ['position', 'color', 'uv']) (this.geometry.attributes[name] as BufferAttribute).needsUpdate = true;
  }

  get count(): number {
    return this.live.length;
  }
}
