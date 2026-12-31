import { BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { BRUSHES, brushAt } from '../../sim/terrain';
import type { Walker } from './river';
import { underFog } from './sightFog';

const HEIGHT = 118;
const BLADES = 8;
/** Between two tufts, before they are nudged about. */
const SPACING = 29;
/** Whoever stands closer than this pushes the grass aside. */
const PARTS = 105;
const WALKERS = 8;
/** How see-through a patch gets with your champion in it, and with only someone else of your side there. */
export const BRUSH_SEEN = { inside: 0.62, watched: 0.36 };

const VERTEX_HEAD = /* glsl */ `
uniform float uTime;
uniform vec3 uWalkers[${WALKERS}];
varying float vUp;
`;

/** Moves the blades after they are placed: the wind, and whoever walks through. */
const VERTEX_SWAY = /* glsl */ `#include <project_vertex>
  vec4 blade = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vec2 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
  vUp = transformed.y / ${HEIGHT.toFixed(1)};
  float give = vUp * vUp;
  float gust = sin(uTime * 1.5 + root.x * 0.013 + root.y * 0.021) * 0.6 + sin(uTime * 3.7 + root.x * 0.05 - root.y * 0.04) * 0.25;
  blade.xz += vec2(0.8, 0.45) * gust * 13.0 * give;
  for (int i = 0; i < ${WALKERS}; i++) {
    vec2 off = root - uWalkers[i].xy;
    float d = length(off);
    float push = uWalkers[i].z * (1.0 - smoothstep(25.0, ${PARTS.toFixed(1)}, d));
    blade.xz += off / max(d, 1.0) * push * 62.0 * give;
    blade.y -= push * 34.0 * give;
  }
  mvPosition = viewMatrix * blade;
  gl_Position = projectionMatrix * mvPosition;`;

/** A tuft: broad blades leaning out from one root. Each is one-sided twice, so both sides catch the same light. */
function tuft(hash: (n: number) => number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + hash(b + 0.3) * 0.7;
    const out = { x: Math.cos(a), z: Math.sin(a) };
    const height = HEIGHT * (0.62 + hash(b + 0.6) * 0.38);
    const lean = 24 + hash(b + 0.9) * 34;
    const width = 7.5 + hash(b + 0.1) * 4;
    const from = 4 + hash(b + 0.7) * 9;
    const first = position.length / 3;
    for (const [t, w] of [[0, 0.75], [0.38, 1], [0.74, 0.66], [1, 0]]) {
      const r = from + lean * t * t;
      // The tip bends over a little.
      const y = height * (t - 0.09 * t * t * t);
      for (const side of w ? [-1, 1] : [0]) {
        position.push(out.x * r - out.z * side * width * w, y, out.z * r + out.x * side * width * w);
        const n = new Vector3(out.x * 0.55 - out.z * side * 0.35, 0.9, out.z * 0.55 + out.x * side * 0.35).normalize();
        normal.push(n.x, n.y, n.z);
      }
    }
    for (const [i, j, k] of [[0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4], [4, 5, 6]]) index.push(first + i, first + j, first + k, first + i, first + k, first + j);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

/** The tall grass: one mesh for each patch in BRUSHES, so each can turn see-through by itself. */
export class BrushGrass {
  readonly root = new Group();
  private readonly time = { value: 0 };
  private readonly walkers = Array.from({ length: WALKERS }, () => new Vector3());
  private readonly parting = new Map<number, Vector3>();
  private readonly patches: { mesh: InstancedMesh; opacity: { value: number } }[];

  constructor(hash: (n: number) => number) {
    const geometry = tuft(hash);
    const tints = [0x4d7f36, 0x5a8d3c, 0x427438, 0x679443].map((c) => new Color(c));
    this.patches = BRUSHES.map((b, n) => {
      const roots: { x: number; y: number; n: number }[] = [];
      for (let y = b.y - b.height / 2 + 12; y < b.y + b.height / 2 - 6; y += SPACING) {
        for (let x = b.x - b.width / 2 + 12; x < b.x + b.width / 2 - 6; x += SPACING) {
          const i = n * 977 + roots.length * 3.7 + x * 0.11;
          const at = { x: x + (hash(i) - 0.5) * SPACING * 0.9, y: y + (hash(i + 0.4) - 0.5) * SPACING * 0.9 };
          if (brushAt(at) === n) roots.push({ ...at, n: i });
        }
      }
      // Nearest to the camera first (it looks up the map's diagonal), so a see-through patch is one layer of grass, not many.
      roots.sort((p, q) => p.x - p.y - (q.x - q.y));
      const opacity = { value: 1 };
      const mesh = new InstancedMesh(geometry, this.material(opacity), roots.length);
      const m = new Matrix4();
      const q = new Quaternion();
      const up = new Vector3(0, 1, 0);
      roots.forEach((r, i) => {
        const size = 0.84 + hash(r.n + 0.2) * 0.3;
        m.compose(new Vector3(r.x, 0, r.y), q.setFromAxisAngle(up, hash(r.n + 0.8) * Math.PI * 2), new Vector3(size, size * (0.92 + hash(r.n + 0.5) * 0.24), size));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, tints[Math.floor(hash(r.n + 0.9) * tints.length)]);
      });
      mesh.receiveShadow = true;
      // Before the other see-through things, which its depth then sorts out: effects behind the grass, effects in front.
      mesh.renderOrder = -0.5;
      this.root.add(mesh);
      return { mesh, opacity };
    });
  }

  private material(opacity: { value: number }): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, transparent: true });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uTime: this.time, uWalkers: { value: this.walkers }, uOpacity: opacity });
      shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <project_vertex>', VERTEX_SWAY);
      shader.fragmentShader = `varying float vUp;\nuniform float uOpacity;\n${shader.fragmentShader}`.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  diffuseColor.rgb *= mix(vec3(0.16, 0.26, 0.2), vec3(1.12, 1.1, 0.95), smoothstep(0.05, 0.95, vUp));
  diffuseColor.a *= uOpacity;`,
      );
    };
    return underFog(material, true);
  }

  /** `seen`: how see-through each patch should be, 0 to 1. */
  update(dt: number, walkers: readonly Walker[], seen: readonly number[]): void {
    this.time.value += dt;
    this.patches.forEach(({ opacity }, i) => {
      opacity.value += (1 - (seen[i] ?? 0) - opacity.value) * Math.min(1, dt * 9);
    });
    const live = new Set<number>();
    for (const { id, pos } of walkers) {
      if (brushAt(pos) < 0) continue;
      live.add(id);
      const w = this.parting.get(id);
      if (w) w.set(pos.x, pos.y, Math.min(1, w.z + dt * 7));
      else this.parting.set(id, new Vector3(pos.x, pos.y, 0));
    }
    let n = 0;
    for (const [id, w] of this.parting) {
      // The grass closes again behind whoever left.
      if (!live.has(id) && (w.z -= dt * 4) <= 0) this.parting.delete(id);
      else if (n < WALKERS) this.walkers[n++].copy(w);
    }
    for (; n < WALKERS; n++) this.walkers[n].z = 0;
  }
}
