import {
  CircleGeometry,
  Color,
  ConeGeometry,
  DataTexture,
  DoubleSide,
  Group,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Vector3,
} from 'three';
import { WORLD_SIZE } from '../../sim/defs';
import { clamp, type Vec } from '../../sim/math';

const MID = WORLD_SIZE.width / 2;
const H = WORLD_SIZE.height;
/** The part of the map with the river in it. */
export const RIVER_BOX = { x0: MID - 440, x1: MID + 440, y0: -60, y1: H + 440 };
/** The pool it ends in, in the alcove. */
const POOL = { x: MID, y: H + 165, rx: 285, ry: 175 };

/** How far inside the water's edge a point is, in world units; negative on land. */
export function shoreDistance(x: number, y: number): number {
  const center = MID + 38 * Math.sin(y * 0.0042 + 0.4) * clamp((POOL.y - y) / 500, 0, 1);
  const half = 215 + 16 * Math.sin(y * 0.0071 + 1) + 9 * Math.sin(y * 0.019);
  const wobble = Math.sin(y * 0.031 + 2) * 5 + Math.sin(x * 0.027 + y * 0.017) * 6;
  const stream = Math.min(half - Math.abs(x - center), POOL.y - y);
  const dx = (x - POOL.x) / POOL.rx;
  const dy = (y - POOL.y) / POOL.ry;
  const pool = (1 - Math.hypot(dx, dy)) * Math.min(POOL.rx, POOL.ry);
  // Joined with a round corner where the stream meets the pool.
  const k = clamp(0.5 + (stream - pool) / 160, 0, 1);
  return pool + (stream - pool) * k + 80 * k * (1 - k) + wobble;
}

/** The shore distance baked for the shader: 0 to 255 stands for -64 to 191 units. */
function shoreTexture(): DataTexture {
  const w = 128;
  const h = 256;
  const data = new Uint8Array(w * h);
  const { x0, x1, y0, y1 } = RIVER_BOX;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      data[j * w + i] = clamp(Math.round(shoreDistance(x0 + ((i + 0.5) / w) * (x1 - x0), y0 + ((j + 0.5) / h) * (y1 - y0)) + 64), 0, 255);
    }
  }
  const tex = new DataTexture(data, w, h, RedFormat);
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A tile of patterns the water is made of, so the shader looks them up instead of computing them
 * for every pixel: soft noise (R, A) and the bright web sunlight draws on a riverbed (G, B).
 */
function patternTexture(): DataTexture {
  const size = 256;
  const rand = (x: number, y: number, seed: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  /** Tiling value noise in a few octaves. */
  const noise = (u: number, v: number, cells: number, seed: number) => {
    let sum = 0;
    let amp = 0.5;
    for (let o = 0; o < 4; o++) {
      const n = cells << o;
      const x = u * n;
      const y = v * n;
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = smooth(x - xi);
      const fy = smooth(y - yi);
      const at = (i: number, j: number) => rand((xi + i) % n, (yi + j) % n, seed + o);
      sum += amp * ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy);
      amp *= 0.5;
    }
    return sum / 0.9375;
  };
  /** 1 on the borders between the cells of a tiling Voronoi pattern, fading into them. */
  const web = (u: number, v: number, n: number, seed: number) => {
    const x = u * n;
    const y = v * n;
    let f1 = 9;
    let f2 = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cx = Math.floor(x) + i;
        const cy = Math.floor(y) + j;
        const wx = (cx + n) % n;
        const wy = (cy + n) % n;
        const d = Math.hypot(cx + rand(wx, wy, seed) - x, cy + rand(wx, wy, seed + 9) - y);
        if (d < f1) [f1, f2] = [d, f1];
        else if (d < f2) f2 = d;
      }
    }
    return Math.max(0, 1 - (f2 - f1) * 2.2);
  };
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const v = j / size;
      const k = (j * size + i) * 4;
      data[k] = noise(u, v, 4, 1) * 255;
      data[k + 1] = web(u, v, 6, 3) * 255;
      data[k + 2] = web(u, v, 7, 21) * 255;
      data[k + 3] = noise(u, v, 6, 40) * 255;
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const VERTEX_HEAD = /* glsl */ `
varying vec2 vGround;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec2 vGround;
uniform float uTime;
uniform sampler2D uShore;
uniform sampler2D uPattern;
uniform vec4 uBox;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uWalkers[WALKERS];

/** Height of the surface's small waves: two patterns drifting downstream at different speeds. */
float waves(vec2 p) {
  return texture2D(uPattern, p / vec2(300.0, 420.0) - vec2(0.004, 0.055) * uTime).r
       + texture2D(uPattern, p.yx / vec2(230.0, 190.0) + vec2(-0.045, 0.014) * uTime).a * 0.7;
}
`;

/** Sets the water's color and opacity, in place of a texture. */
const FRAGMENT_COLOR = /* glsl */ `
  vec2 ground = vGround;
  float noiseA = texture2D(uPattern, ground / 210.0 + vec2(0.012, -0.02) * uTime).r;
  float shore = texture2D(uShore, (ground - uBox.xy) / uBox.zw).r * 255.0 - 64.0;
  float inside = shore + (noiseA - 0.5) * 16.0;
  float depth = smoothstep(0.0, 170.0, inside);
  float wave = waves(ground);

  // Rings around whoever wades through.
  float rings = 0.0;
  for (int i = 0; i < WALKERS; i++) {
    float d = distance(ground, uWalkers[i].xy);
    rings += uWalkers[i].z * smoothstep(0.35, 1.0, sin(d * 0.17 - uTime * 7.0 + noiseA * 2.0)) * exp(-d / 48.0) * smoothstep(14.0, 34.0, d);
  }

  vec3 water = mix(uShallow, uDeep, depth);
  // Slow light and dark patches keep the deep part from looking flat.
  water *= 0.8 + 0.42 * texture2D(uPattern, ground / 620.0 - vec2(0.0, 0.012) * uTime).a;

  // Sunlight on the bed: two webs swim across each other, and only where both are bright does it show.
  vec2 bend = (vec2(noiseA, wave * 0.6) - 0.5) * 42.0;
  float web = min(texture2D(uPattern, (ground + bend) / 470.0 + vec2(0.011, -0.034) * uTime).g,
                  texture2D(uPattern, (ground.yx - bend) / 410.0 + vec2(-0.022, 0.013) * uTime).b);
  water += vec3(0.42, 0.72, 0.62) * smoothstep(0.42, 1.0, web) * mix(0.44, 0.13, depth);

  // The current: long soft streaks running downstream.
  float current = texture2D(uPattern, vec2(ground.x / 170.0 + noiseA * 0.14, ground.y / 1150.0 - uTime * 0.05)).r;
  water += vec3(0.30, 0.48, 0.50) * smoothstep(0.56, 0.78, current) * 0.42 * depth;

  // Foam: a broken line on the water's edge, and small waves lapping toward it.
  float edge = 1.0 - smoothstep(3.0, 11.0 + noiseA * 9.0, inside);
  float lap = smoothstep(0.80, 1.0, sin(inside * 0.115 + uTime * 1.15 + noiseA * 7.0)) * exp(-max(inside, 0.0) / 42.0) * smoothstep(0.42, 0.6, wave * 0.6);
  float foam = clamp(edge * 0.75 + lap * 0.8 + rings * 0.85, 0.0, 1.0);
  water = mix(water, vec3(0.80, 0.93, 0.92), foam);

  // Glints: the few crests that catch the sun.
  float glint = smoothstep(1.02, 1.16, wave) * smoothstep(0.62, 0.8, texture2D(uPattern, ground / 95.0 + vec2(0.03, -0.05) * uTime).a);
  water += glint * 0.4;

  diffuseColor.rgb = water;
  diffuseColor.a = smoothstep(-2.0, 7.0, inside) * clamp(mix(0.52, 0.94, depth) + foam * 0.5, 0.0, 1.0);
`;

/** Tilts the surface along its waves, so the light plays on it. */
const FRAGMENT_NORMAL = /* glsl */ `
  float e = 5.0;
  vec3 tilt = vec3(waves(ground - vec2(e, 0.0)) - waves(ground + vec2(e, 0.0)), 0.24, waves(ground - vec2(0.0, e)) - waves(ground + vec2(0.0, e)));
  normal = normalize((viewMatrix * vec4(normalize(tilt), 0.0)).xyz);
`;

/** How many units at once leave rings in the water. */
const WALKERS = 8;

/** Someone on the ground, for the rings they leave. */
export interface Walker {
  id: number;
  pos: Vec;
}

/** The river's surface: a flat sheet whose shader does all the work. Lit and shadowed like the ground under it. */
export class Water {
  readonly mesh: Mesh;
  private readonly time = { value: 0 };
  private readonly walkers = Array.from({ length: WALKERS }, () => new Vector3());
  /** Where each was last frame, and how strongly it stirs the water: 0 standing still, 1 walking. */
  private readonly stirring = new Map<number, { pos: Vec; stir: number }>();

  constructor() {
    const { x0, x1, y0, y1 } = RIVER_BOX;
    const material = new MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.55, metalness: 0 });
    const uniforms = {
      uTime: this.time,
      uShore: { value: shoreTexture() },
      uPattern: { value: patternTexture() },
      uBox: { value: [x0, y0, x1 - x0, y1 - y0] },
      uShallow: { value: new Color(0x43a094) },
      uDeep: { value: new Color(0x1a6880) },
      uWalkers: { value: this.walkers },
    };
    material.defines = { ...material.defines, WALKERS };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = (VERTEX_HEAD + shader.vertexShader).replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGround = (modelMatrix * vec4(position, 1.0)).xz;');
      shader.fragmentShader = (FRAGMENT_HEAD + shader.fragmentShader).replace('#include <map_fragment>', FRAGMENT_COLOR).replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL);
    };
    this.mesh = new Mesh(new PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2), material);
    this.mesh.position.set((x0 + x1) / 2, 1.5, (y0 + y1) / 2);
    this.mesh.receiveShadow = true;
    // Under everything else see-through: ranges, aim lanes and spells are drawn on top of it.
    this.mesh.renderOrder = -1;
  }

  update(dt: number, walkers: readonly Walker[]): void {
    this.time.value += dt;
    let n = 0;
    const seen = new Set<number>();
    for (const { id, pos } of walkers) {
      if (pos.x < RIVER_BOX.x0 || pos.x > RIVER_BOX.x1 || shoreDistance(pos.x, pos.y) < 5) continue;
      const was = this.stirring.get(id);
      const speed = was && dt > 0 ? Math.hypot(pos.x - was.pos.x, pos.y - was.pos.y) / dt : 0;
      const stir = (was?.stir ?? 0) + ((speed > 40 ? 1 : 0.12) - (was?.stir ?? 0)) * Math.min(1, dt * 5);
      this.stirring.set(id, { pos: { ...pos }, stir });
      seen.add(id);
      if (n < WALKERS) this.walkers[n++].set(pos.x, pos.y, stir);
    }
    for (const id of this.stirring.keys()) if (!seen.has(id)) this.stirring.delete(id);
    for (; n < WALKERS; n++) this.walkers[n].z = 0;
  }
}

/** Lily pads on the still edges and reeds along the banks. Only for looks: everyone walks through them. */
export function buildRiverPlants(hash: (n: number) => number): Group {
  const { x0, x1, y0, y1 } = RIVER_BOX;
  const group = new Group();
  const spots = (count: number, seed: number, fits: (d: number, y: number) => boolean) => {
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < 4000 && out.length < count; i++) {
      const x = x0 + hash(i * 1.31 + seed) * (x1 - x0);
      const y = y0 + hash(i * 2.17 + seed) * (y1 - y0);
      if (fits(shoreDistance(x, y), y)) out.push({ x, y });
    }
    return out;
  };
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);

  const pads = spots(26, 3, (d, y) => d > 22 && d < 62 && (y < 260 || y > H - 120));
  const pad = new InstancedMesh(
    new CircleGeometry(1, 14, 0.25, Math.PI * 2 - 0.5).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: DoubleSide }),
    pads.length,
  );
  const blooms = pads.filter((_, i) => i % 5 === 0);
  const bloom = new InstancedMesh(new ConeGeometry(6, 9, 6).rotateX(Math.PI).translate(0, 7, 0), new MeshStandardMaterial({ color: 0xf2c4dc, flatShading: true, roughness: 0.7 }), blooms.length);
  const greens = [0x3f7d3a, 0x4f8f41, 0x356c36].map((c) => new Color(c));
  pads.forEach((p, i) => {
    const s = 11 + hash(i + 70) * 12;
    m.compose(new Vector3(p.x, 3, p.y), q.setFromAxisAngle(up, hash(i + 71) * 6.28), new Vector3(s, 1, s));
    pad.setMatrixAt(i, m);
    pad.setColorAt(i, greens[i % greens.length]);
  });
  blooms.forEach((p, i) => bloom.setMatrixAt(i, m.makeTranslation(p.x, 3, p.y)));

  const tufts = spots(34, 11, (d, y) => d > -26 && d < 6 && (y < 150 || y > H - 40));
  const blades = tufts.flatMap((p, i) => Array.from({ length: 7 }, (_, j) => ({ x: p.x + (hash(i * 9 + j) - 0.5) * 34, y: p.y + (hash(i * 7 + j + 0.4) - 0.5) * 34, n: i * 7 + j })));
  const blade = new InstancedMesh(new ConeGeometry(2.6, 1, 4).translate(0, 0.5, 0), new MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9 }), blades.length);
  const reeds = [0x5f8a3e, 0x7a9a4a, 0x4b7437].map((c) => new Color(c));
  const lean = new Vector3();
  blades.forEach((b, i) => {
    q.setFromAxisAngle(lean.set(hash(b.n + 5) - 0.5, 0, hash(b.n + 6) - 0.5).normalize(), 0.1 + hash(b.n + 7) * 0.22);
    m.compose(new Vector3(b.x, 0, b.y), q, new Vector3(1, 34 + hash(b.n + 8) * 40, 1));
    blade.setMatrixAt(i, m);
    blade.setColorAt(i, reeds[b.n % reeds.length]);
  });
  for (const mesh of [pad, bloom, blade]) {
    mesh.castShadow = mesh !== pad;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
