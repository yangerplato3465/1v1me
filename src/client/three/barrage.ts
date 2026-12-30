import { AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, Group, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, type Texture } from 'three';
import { makeLaneTexture } from './ribbons';

/**
 * Skyline Barrage in flight: a crescent of fire, open at the back, its horns drawn out into
 * long flames. Its outer edge is exactly as wide and reaches exactly as far forward as the
 * missile hits. Built flat along +X and lit by a shader whose flames run from the nose back
 * to the tips.
 */

const FIRE_VERTEX = /* glsl */ `
attribute vec3 aFire;
uniform float uTime;
uniform float uGrown;
varying vec3 vFire;
void main() {
  vFire = aFire;
  vec3 p = position;
  // The horns are drawn out as it flies: they never reach back past the bow it left.
  if (p.x < 0.0) p.x *= uGrown;
  // The horns lash as it flies, more toward their tips.
  float q = max(0.0, abs(aFire.x) - 0.45);
  p.z += sign(aFire.x) * sin(q * 9.0 - uTime * 17.0 + aFire.x) * 20.0 * q;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  return 0.55 * noise(p) + 0.3 * noise(p * 2.1 + 7.3) + 0.15 * noise(p * 4.3 + 1.7);
}
vec3 fire(float heat) {
  vec3 c = mix(vec3(0.85, 0.2, 0.02), vec3(1.0, 0.56, 0.07), smoothstep(0.08, 0.4, heat));
  c = mix(c, vec3(1.0, 0.83, 0.28), smoothstep(0.38, 0.66, heat));
  return mix(c, vec3(1.0, 0.98, 0.82), smoothstep(0.68, 0.98, heat));
}`;

/** vFire: x from -1 to 1 round the crescent (0 its nose), y from -1 (inside) to 1 (outside), z which layer. */
const FIRE_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uPower;
varying vec3 vFire;
${NOISE}
void main() {
  float s = abs(vFire.x);
  float y = vFire.y;
  float side = vFire.x * 5.0; // the two horns burn differently, without a seam at the nose
  float n = fbm(vec2(s * 6.0 - uTime * 5.5, y * 1.9 + side + vFire.z * 13.0));
  float fine = noise(vec2(s * 15.0 - uTime * 11.0, y * 5.0 + side));
  // The leading edge licks a little; inside, tongues of flame reach in and tear.
  float lick = 0.56 + 0.16 * (n - 0.5) + 0.05 * (fine - 0.5);
  float outer = 1.0 - smoothstep(lick - 0.1, lick + 0.06, y);
  float reach = mix(0.1, -1.05, clamp(n * 1.9 - 0.35, 0.0, 1.0));
  float inner = smoothstep(reach - 0.08, reach + 0.42, y);
  float body = outer * inner;
  // The horns burn away toward their tips, tearing into separate flames.
  float burn = smoothstep(0.0, 0.3, n * 1.5 + 0.62 - s * 1.35) * (1.0 - smoothstep(0.8, 1.0, s));
  body *= burn;
  float edge = exp(-pow((y - 0.26) / 0.3, 2.0));
  float heat = body * (0.24 + 0.55 * n + 0.22 * (fine - 0.4) + 0.42 * edge * (1.0 - s) - 0.16 * s) * (1.0 - 0.45 * vFire.z);
  float halo = 0.3 * exp(-pow(max(0.0, abs(y - 0.1) - 0.3) / 0.3, 2.0)) * (1.0 - s) * (1.0 - s);
  halo *= 1.0 - smoothstep(0.75, 1.0, abs(y));
  float a = clamp(body * (0.55 + 0.6 * heat), 0.0, 1.0) * (1.0 - 0.45 * vFire.z) * uPower;
  vec3 c = fire(heat) * a + vec3(1.0, 0.45, 0.08) * halo * uPower * (1.0 - a);
  gl_FragColor = vec4(c, a * 0.82);
}`;

/** The glow held inside the horns: thin, streaked, gone toward the back. */
const FILL_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uPower;
varying vec3 vFire;
${NOISE}
void main() {
  float x = vFire.x; // 0 at the nose, 1 at the back
  float z = vFire.y;
  float n = fbm(vec2(x * 2.6 - uTime * 4.5, z * 5.0));
  float streak = smoothstep(0.5, 0.82, fbm(vec2(x * 1.4 - uTime * 6.0, z * 9.0 + 4.0)));
  float a = (0.13 + 0.26 * n + 0.4 * streak) * (1.0 - smoothstep(0.25, 1.0, x)) * (1.0 - smoothstep(0.7, 1.0, abs(z)));
  a *= uPower * smoothstep(0.0, 0.08, x);
  gl_FragColor = vec4(mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.85, 0.4), streak) * a, a * 0.3);
}`;

const NOSE = 0.5;

/** The middle line of the crescent at s (-1 to 1): a half circle, then the horns trailing back. */
function spine(s: number, r: number, horn: number): { x: number; z: number; nx: number; nz: number; half: number } {
  const side = s < 0 ? -1 : 1;
  const m = Math.abs(s);
  const half = r * (0.05 + 0.3 * Math.pow(1 - m, 0.85));
  const inset = r - half * 0.55;
  if (m <= NOSE) {
    const a = (m / NOSE) * (Math.PI / 2);
    return { x: Math.cos(a) * inset, z: side * Math.sin(a) * inset, nx: Math.cos(a), nz: side * Math.sin(a), half };
  }
  const q = (m - NOSE) / (1 - NOSE);
  return { x: -q * horn, z: side * (inset + r * 0.2 * Math.pow(q, 1.4)), nx: 0, nz: side, half };
}

function grid(cols: number, rows: number, at: (u: number, v: number) => [number, number, number, number, number, number]): BufferGeometry {
  const pos: number[] = [];
  const fire: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= cols; i++) {
    for (let j = 0; j <= rows; j++) {
      const [x, y, z, a, b, c] = at(i / cols, j / rows);
      pos.push(x, y, z);
      fire.push(a, b, c);
      if (i < cols && j < rows) {
        const k = i * (rows + 1) + j;
        idx.push(k, k + rows + 1, k + 1, k + 1, k + rows + 1, k + rows + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aFire', new BufferAttribute(new Float32Array(fire), 3));
  g.setIndex(idx);
  return g;
}

/** Crescents by hit width; every barrage of a width shares them. */
const shapes = new Map<number, { crescent: BufferGeometry; lip: BufferGeometry; fill: BufferGeometry }>();
function shapesFor(width: number) {
  let s = shapes.get(width);
  if (s) return s;
  const r = width / 2;
  const horn = width * 0.95;
  s = {
    crescent: grid(72, 8, (u, v) => {
      const m = u * 2 - 1;
      const c = spine(m, r, horn);
      const y = v * 2 - 1;
      // The strip is wider than the fire on it, to leave room for the glow.
      const d = y * c.half * 1.8;
      return [c.x + c.nx * d, 6 * (1 - Math.abs(m)), c.z + c.nz * d, m, y, 0];
    }),
    // A low wall of flame standing on the leading edge, so the crescent has a body.
    lip: grid(56, 5, (u, v) => {
      const m = (u * 2 - 1) * 0.72;
      const c = spine(m, r, horn);
      const lean = 6 - 40 * v;
      return [c.x + c.nx * lean, 4 + v * r * 0.36 * (1 - Math.abs(m)), c.z + c.nz * lean, m, 0.5 - v * 1.5, 1];
    }),
    fill: grid(20, 12, (u, v) => {
      const z = v * 2 - 1;
      const front = Math.sqrt(Math.max(0, 1 - z * z)) * r * 0.86;
      return [front - u * (front + horn * 0.62), 0, z * r * 0.86, u, z, 0];
    }),
  };
  shapes.set(width, s);
  return s;
}

let lane: Texture | null = null;

/** Seconds of flight the heat it leaves on the ground covers. */
const LANE_SECONDS = 0.36;

export class BarrageBody {
  readonly root = new Group();
  private readonly fire = new Group();
  private readonly materials: ShaderMaterial[] = [];
  private readonly heat: Mesh;
  private readonly heatMaterial: MeshBasicMaterial;
  private age = 0;

  constructor(private readonly width: number, private readonly speed: number) {
    const shape = shapesFor(width);
    const material = (fragmentShader: string) => {
      const m = new ShaderMaterial({
        uniforms: { uTime: { value: Math.random() * 10 }, uPower: { value: 1 }, uGrown: { value: 0 } },
        vertexShader: FIRE_VERTEX,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        // Colors come out already multiplied by alpha: solid where it burns, pure light where it glows.
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
      });
      this.materials.push(m);
      return m;
    };
    const flame = material(FIRE_FRAGMENT);
    const fill = new Mesh(shape.fill, material(FILL_FRAGMENT));
    const crescent = new Mesh(shape.crescent, flame);
    const lip = new Mesh(shape.lip, flame);
    fill.renderOrder = 4;
    crescent.renderOrder = 5;
    lip.renderOrder = 6;
    this.fire.add(fill, crescent, lip);
    this.root.add(this.fire);
    for (const m of [fill, crescent, lip]) m.frustumCulled = false;

    // Heat left on the ground behind it, soon gone.
    lane ??= makeLaneTexture();
    // Three cuts along it: nothing at the front, strongest a little way back, nothing at the far end.
    const plane = grid(2, 1, (u, v) => [u === 0.5 ? -0.2 : -u, 0, v - 0.5, 0, 0, 0]);
    plane.setAttribute('uv', new BufferAttribute(new Float32Array([0.5, 0, 0.5, 1, 0.5, 0, 0.5, 1, 0.5, 0, 0.5, 1]), 2));
    plane.setAttribute('color', new BufferAttribute(new Float32Array([0, 0, 1, 1, 0, 0].flatMap((a) => [1, 1, 1, a])), 4));
    this.heatMaterial = new MeshBasicMaterial({ map: lane, color: 0xff8a20, opacity: 0.3, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false });
    this.heat = new Mesh(plane, this.heatMaterial);
    this.heat.renderOrder = 3;
    this.heat.frustumCulled = false;
    this.root.add(this.heat);
  }

  /** `height` is how far the missile flies above the ground, where its lane lies. */
  update(dt: number, height: number): void {
    this.age += dt;
    const t = this.age;
    for (const m of this.materials) {
      m.uniforms.uTime.value += dt;
      m.uniforms.uPower.value = Math.min(1, t / 0.04);
      m.uniforms.uGrown.value = Math.min(1, (this.speed * t) / (this.width * 1.1));
    }
    // It leaves the bow as a long lance of flame and snaps open to its full width.
    const open = 1 - Math.pow(1 - Math.min(1, t / 0.15), 3);
    const long = 1 + 0.4 * Math.pow(1 - Math.min(1, t / 0.22), 2);
    this.fire.scale.set(long, 1, 0.3 + 0.7 * open);
    const flown = Math.min(this.speed * LANE_SECONDS, this.speed * t);
    this.heat.position.set(this.width * 0.32, 3.5 - height, 0);
    this.heat.scale.set(Math.max(1, flown), 1, this.width * (0.3 + 0.7 * open));
  }

  dispose(): void {
    for (const m of this.materials) m.dispose();
    this.heatMaterial.dispose();
    this.heat.geometry.dispose();
  }
}
