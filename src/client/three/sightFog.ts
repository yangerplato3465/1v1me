import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector4,
  WebGLRenderTarget,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { WORLD_SIZE } from '../../sim/defs';
import type { Vec } from '../../sim/math';
import { someSight, type SightView } from '../../sim/sight';
import { ALCOVE_WALL, BRUSHES, BRUSH_CORNER, brushAt } from '../../sim/terrain';
import type { Team, Unit } from '../../sim/world';

/** The ground the mask covers; past its edges the scenery goes by the nearest part of it. */
const BOX = { x: -100, y: -60, w: WORLD_SIZE.width + 200, h: 2160 };
const MAX_EYES = 64;
/** Ground this far inside the edge of what an eye sees starts getting dark. */
const SOFT = 170;
/** Seconds for new ground to light up, and to darken again. */
const IN_SECONDS = 0.22;
const OUT_SECONDS = 0.45;
/** What unseen scenery keeps of its light, per color. */
const UNSEEN = 'vec3(0.27, 0.32, 0.44)';

const lit = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
lit.needsUpdate = true;
/** Shared by all scenery: everything is in the light until a SightFog says otherwise. */
const mask: { value: Texture } = { value: lit };

const patched = new WeakSet<Material>();

/**
 * Makes a scenery material go dark where your side doesn't see. `rooted` things are lit as a whole
 * by what their origin stands on.
 */
export function underFog<T extends Material>(material: T, rooted = false): T {
  if (patched.has(material)) return material;
  patched.add(material);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uSight = mask;
    shader.vertexShader = `varying vec2 vSightAt;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
  vec4 sightAt = vec4(${rooted ? 'vec3(0.0)' : 'transformed'}, 1.0);
  #ifdef USE_INSTANCING
    sightAt = instanceMatrix * sightAt;
  #endif
  vSightAt = ((modelMatrix * sightAt).xz - vec2(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)})) / vec2(${BOX.w.toFixed(1)}, ${BOX.h.toFixed(1)});`,
    );
    shader.fragmentShader = `varying vec2 vSightAt;\nuniform sampler2D uSight;\n${shader.fragmentShader}`.replace(
      '#include <opaque_fragment>',
      `outgoingLight *= mix(${UNSEEN}, vec3(1.0), texture2D(uSight, vSightAt).r);\n#include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `${key}|sight${rooted}`;
  return material;
}

/** The same for everything under `root`. */
export function allUnderFog(root: Object3D): void {
  root.traverse((o) => {
    const { material } = o as Mesh;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) underFog(m);
  });
}

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform vec4 uEyes[${MAX_EYES}];
uniform int uCount;
uniform vec4 uBrushes[${BRUSHES.length}];
uniform float uLit[${BRUSHES.length}];
const float WALL = ${WORLD_SIZE.height.toFixed(1)};
const float X0 = ${ALCOVE_WALL[0].x.toFixed(1)};
const float X1 = ${ALCOVE_WALL[ALCOVE_WALL.length - 1].x.toFixed(1)};

/** 0 where the lane's lower wall stands between the two, one of them in the alcove. */
float clearOfWall(vec2 a, vec2 b) {
  if ((a.y > WALL) == (b.y > WALL)) return 1.0;
  float x = a.x + (b.x - a.x) * (WALL - a.y) / (b.y - a.y);
  return smoothstep(X0 - 30.0, X0 + 30.0, x) * (1.0 - smoothstep(X1 - 30.0, X1 + 30.0, x));
}

void main() {
  vec2 at = vec2(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}) + vUv * vec2(${BOX.w.toFixed(1)}, ${BOX.h.toFixed(1)});
  // The jungle past the lower wall is only scenery: lit like the lane beside it.
  bool scenery = at.y > WALL && (at.x < X0 - 90.0 || at.x > X1 + 90.0);
  float seen = 0.0;
  for (int i = 0; i < ${MAX_EYES}; i++) {
    if (i >= uCount) break;
    vec4 eye = uEyes[i];
    float s = eye.w * (1.0 - smoothstep(eye.z - ${SOFT.toFixed(1)}, eye.z + 30.0, distance(at, eye.xy)));
    if (s > seen && !scenery) s *= clearOfWall(eye.xy, at);
    seen = max(seen, s);
  }
  for (int i = 0; i < ${BRUSHES.length}; i++) {
    vec2 d = abs(at - uBrushes[i].xy) - uBrushes[i].zw + ${BRUSH_CORNER.toFixed(1)};
    float edge = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - ${BRUSH_CORNER.toFixed(1)};
    seen *= mix(uLit[i], 1.0, smoothstep(-14.0, 14.0, edge));
  }
  gl_FragColor = vec4(vec3(seen), 1.0);
}
`;

interface Eye {
  pos: Vec;
  radius: number;
  strength: number;
}

/**
 * The fog of war: a picture of the map from above, light where your side sees, by the same rules
 * the match goes by (sim/sight.ts). The scenery's materials look themselves up in it.
 */
export class SightFog {
  /** How well your side sees into each patch of brush, 0 to 1. */
  readonly brush: number[] = BRUSHES.map(() => 0);
  private readonly target = new WebGLRenderTarget(512, 136, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping });
  private readonly eyes = new Map<string, Eye>();
  private readonly packed = Array.from({ length: MAX_EYES }, () => new Vector4());
  private readonly count = { value: 0 };
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private started = false;

  constructor() {
    const material = new ShaderMaterial({
      uniforms: {
        uEyes: { value: this.packed },
        uCount: this.count,
        uBrushes: { value: BRUSHES.map((b) => new Vector4(b.x, b.y, b.width / 2, b.height / 2)) },
        uLit: { value: this.brush },
      },
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    mask.value = this.target.texture;
  }

  update(gl: WebGLRenderer, view: SightView, team: Team, renderPos: (u: Unit) => Vec, dt: number): void {
    // Already lit when the match comes up.
    const rise = this.started ? dt / IN_SECONDS : 1;
    this.started = true;
    const inside = BRUSHES.map(() => false);
    const live = new Set<string>();
    someSight(view, team, (from, radius, source) => {
      const unit = source && 'def' in source ? source : null;
      const key = unit ? `u${unit.id}` : `s${source?.id ?? ''}`;
      live.add(key);
      const patch = brushAt(from);
      if (patch >= 0) inside[patch] = true;
      const pos = unit ? renderPos(unit) : from;
      const eye = this.eyes.get(key);
      if (!eye) {
        this.eyes.set(key, { pos: { ...pos }, radius, strength: rise });
        return false;
      }
      // Ground lit by something in flight moves once a tick; follow it smoothly.
      const k = unit || Math.hypot(pos.x - eye.pos.x, pos.y - eye.pos.y) > 500 ? 1 : Math.min(1, dt * 18);
      eye.pos = { x: eye.pos.x + (pos.x - eye.pos.x) * k, y: eye.pos.y + (pos.y - eye.pos.y) * k };
      eye.radius = radius;
      eye.strength = Math.min(1, eye.strength + rise);
      return false;
    });
    let n = 0;
    for (const [key, eye] of this.eyes) {
      if (!live.has(key) && (eye.strength -= dt / OUT_SECONDS) <= 0) this.eyes.delete(key);
      else if (n < MAX_EYES) this.packed[n++].set(eye.pos.x, eye.pos.y, eye.radius, eye.strength);
    }
    this.count.value = n;
    inside.forEach((seen, i) => (this.brush[i] = Math.min(1, Math.max(0, this.brush[i] + (seen ? rise : -dt / OUT_SECONDS)))));
    gl.setRenderTarget(this.target);
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(null);
  }
}
