import { pixelRatio } from '../graphics';
import { loadSettings } from '../settings';
import {
  AdditiveBlending,
  AmbientLight,
  AnimationMixer,
  CanvasTexture,
  Clock,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh as ThreeMesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type MeshStandardMaterial,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { GLTF_CHAMPIONS, loadModel, type GltfChampionSpec } from './gltfChampion';

/**
 * Champion select's art, made from the champions' own 3D models since there are no splash
 * paintings: a live "splash" behind the screen (the hovered champion idling under dramatic
 * light, like LoL's splash art backdrop) and still portraits for the grid, the player cards
 * and the loading screen.
 */

type Rig = { scene: Scene; camera: PerspectiveCamera };

/** Key light warm from the front-left, a cool hextech rim from behind, dark everywhere else. */
function stage(): Scene {
  const scene = new Scene();
  scene.add(new HemisphereLight(0x8fb4d8, 0x0a0f14, 0.55));
  scene.add(new AmbientLight(0xffffff, 0.15));
  const key = new DirectionalLight(0xffe2b8, 2.6);
  key.position.set(-1.6, 2.6, 2.4);
  scene.add(key);
  const rim = new DirectionalLight(0x3fd8ff, 3.2);
  rim.position.set(1.8, 1.6, -2.2);
  scene.add(rim);
  const under = new PointLight(0xc8aa6e, 1.2, 4);
  under.position.set(0, 0.1, 0.8);
  scene.add(under);
  return scene;
}

/** A posed copy of the champion's model, in the file's own units (metres, facing +Z). */
async function figure(spec: GltfChampionSpec, team: number): Promise<{ group: Group; mixer: AnimationMixer }> {
  const gltf = await loadModel(spec.file);
  const group = cloneSkinned(gltf.scene) as Group;
  group.traverse((o) => {
    const mesh = o as ThreeMesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    const material = (mesh.material as MeshStandardMaterial).clone();
    if (material.name === spec.teamMaterial) material.color.setHex(team);
    mesh.material = material;
  });
  const mixer = new AnimationMixer(group);
  const idle = gltf.animations.find((c) => c.name === 'Idle');
  if (idle) mixer.clipAction(idle).play();
  return { group, mixer };
}

export type PortraitKind = 'icon' | 'card';

/** Renders still portraits as image URLs: square head-and-shoulders icons, tall full-body cards. */
export async function renderPortraits(champIds: string[], team: number): Promise<Record<string, Partial<Record<PortraitKind, string>>>> {
  const out: Record<string, Partial<Record<PortraitKind, string>>> = {};
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  try {
    for (const id of champIds) {
      const spec = GLTF_CHAMPIONS[id];
      if (!spec) continue;
      const { group, mixer } = await figure(spec, team);
      mixer.update(0.4); // a moment into the idle, not the bind pose
      const scene = stage();
      scene.add(group);
      const h = spec.fileHeight;
      const shots: Record<PortraitKind, { w: number; h: number; rig: () => Rig }> = {
        icon: {
          w: 192,
          h: 192,
          rig: () => {
            const camera = new PerspectiveCamera(26, 1, 0.01, 50);
            camera.position.set(0.35 * h, 0.86 * h, 1.25 * h);
            camera.lookAt(0, 0.8 * h, 0);
            return { scene, camera };
          },
        },
        card: {
          w: 300,
          h: 540,
          rig: () => {
            const camera = new PerspectiveCamera(30, 300 / 540, 0.01, 50);
            camera.position.set(0.45 * h, 0.6 * h, 2.35 * h);
            camera.lookAt(0, 0.53 * h, 0);
            return { scene, camera };
          },
        },
      };
      out[id] = {};
      for (const [kind, shot] of Object.entries(shots) as [PortraitKind, (typeof shots)[PortraitKind]][]) {
        renderer.setSize(shot.w, shot.h, false);
        const { camera } = shot.rig();
        renderer.render(scene, camera);
        out[id][kind] = renderer.domElement.toDataURL('image/png');
      }
    }
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return out;
}

/** The live backdrop: one champion at a time, idling, easing in when the pick changes. */
export class Showcase {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = stage();
  private readonly camera = new PerspectiveCamera(30, 1, 0.01, 60);
  private readonly clock = new Clock();
  private current: { id: string; group: Group; mixer: AnimationMixer; born: number } | null = null;
  private wanted: string | null = null;
  private frame = 0;
  private disposed = false;

  constructor(private readonly team: number) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(pixelRatio(loadSettings().graphics === 'low'));
    this.canvas = this.renderer.domElement;
    const loop = () => {
      if (this.disposed) return;
      this.render();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  /** Shows this champion (null: nobody). */
  show(id: string | null): void {
    if (id === this.wanted) return;
    this.wanted = id;
    const spec = id ? GLTF_CHAMPIONS[id] : undefined;
    if (!id || !spec) {
      this.swap(null);
      return;
    }
    void figure(spec, this.team).then(({ group, mixer }) => {
      if (this.disposed || this.wanted !== id) return;
      group.scale.setScalar(1 / spec.fileHeight); // 1 unit tall, whoever it is
      this.swap({ id, group, mixer, born: this.clock.elapsedTime });
    });
  }

  private swap(next: Showcase['current']): void {
    if (this.current) this.scene.remove(this.current.group);
    this.current = next;
    if (next) this.scene.add(next.group);
  }

  private render(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Full figure under the grid, feet near the LOCK IN button: head at ~40% of the screen.
    this.camera.position.set(0.45, 0.72, 3.9);
    this.camera.lookAt(0, 0.8, 0);
    this.camera.updateProjectionMatrix();
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.current) {
      const c = this.current;
      c.mixer.update(dt);
      // Eases in: rises, turns toward the camera and grows into place.
      const t = Math.min(1, (this.clock.elapsedTime - c.born) / 0.6);
      const e = 1 - (1 - t) ** 3;
      c.group.position.set(0, -0.06 * (1 - e), 0);
      c.group.rotation.y = -0.45 * (1 - e) + 0.18 + Math.sin(this.clock.elapsedTime * 0.4) * 0.03;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** A soft round glow on the ground, drawn once into a canvas. */
function groundGlow(color: string, size: number): ThreeMesh {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  const mesh = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const plane = new ThreeMesh(new PlaneGeometry(size, size), mesh);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

/**
 * The main menu's backdrop: a duel. Two champions face off on a lit ground, blue on the left
 * and red on the right, and every few seconds the pair sinks away and a new matchup rises.
 */
export class MenuStage {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = stage();
  private readonly camera = new PerspectiveCamera(28, 1, 0.01, 60);
  private readonly clock = new Clock();
  private fighters: { group: Group; mixer: AnimationMixer; side: -1 | 1; born: number; leaving: number | null }[] = [];
  private round = 0;
  private nextSwap = 0;
  private frame = 0;
  private disposed = false;

  constructor(
    private readonly champIds: string[],
    private readonly teams: { blue: number; red: number },
    private readonly still = false,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(pixelRatio(loadSettings().graphics === 'low'));
    this.canvas = this.renderer.domElement;
    this.scene.add(groundGlow('rgba(200,170,110,0.55)', 2.6));
    const left = groundGlow('rgba(61,139,255,0.5)', 1.1);
    left.position.set(-0.55, 0.002, 0);
    const right = groundGlow('rgba(255,77,94,0.5)', 1.1);
    right.position.set(0.55, 0.002, 0);
    this.scene.add(left, right);
    void this.matchup();
    const loop = () => {
      if (this.disposed) return;
      this.render();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  /** The next pair, in order: every champion meets every other one. */
  private async matchup(): Promise<void> {
    const ids = this.champIds.filter((id) => GLTF_CHAMPIONS[id]);
    if (ids.length < 2) return;
    // Every pairing once, then again with sides swapped.
    const pairs = ids.flatMap((x, i) => ids.slice(i + 1).map((y) => [x, y]));
    const n = this.round++;
    const [x, y] = pairs[n % pairs.length];
    const [a, b] = Math.floor(n / pairs.length) % 2 ? [y, x] : [x, y];
    const pair = await Promise.all([
      figure(GLTF_CHAMPIONS[a], this.teams.blue).then((f) => ({ ...f, spec: GLTF_CHAMPIONS[a] })),
      figure(GLTF_CHAMPIONS[b], this.teams.red).then((f) => ({ ...f, spec: GLTF_CHAMPIONS[b] })),
    ]);
    if (this.disposed) return;
    const now = this.clock.elapsedTime;
    for (const f of this.fighters) f.leaving ??= now;
    pair.forEach(({ group, mixer, spec }, i) => {
      group.scale.setScalar(1 / spec.fileHeight);
      this.scene.add(group);
      this.fighters.push({ group, mixer, side: i === 0 ? -1 : 1, born: now + 0.25 + i * 0.15, leaving: null });
    });
    this.nextSwap = now + 7;
  }

  private render(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.position.set(0, 0.6, 4.3);
    this.camera.lookAt(0, 0.48, 0);
    this.camera.updateProjectionMatrix();
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const now = this.clock.elapsedTime;
    if (!this.still && this.nextSwap && now >= this.nextSwap) {
      this.nextSwap = 0;
      void this.matchup();
    }
    for (const f of this.fighters) {
      f.mixer.update(dt);
      // Rises into place facing the other one; leaving, sinks and turns away.
      const t = this.still ? 1 : Math.max(0, Math.min(1, (now - f.born) / 0.7));
      const enter = 1 - (1 - t) ** 3;
      const out = f.leaving === null ? 0 : Math.min(1, (now - f.leaving) / 0.5);
      const leave = out ** 2;
      f.group.visible = t > 0;
      f.group.position.set(f.side * (0.55 + 0.25 * (1 - enter) + 0.2 * leave), -0.9 * leave - 0.15 * (1 - enter), 0);
      f.group.rotation.y = -f.side * (Math.PI / 2 - 0.55) + Math.sin(now * 0.5 + f.side) * 0.03;
    }
    const gone = this.fighters.filter((f) => f.leaving !== null && now - f.leaving > 0.5);
    for (const f of gone) this.scene.remove(f.group);
    this.fighters = this.fighters.filter((f) => !gone.includes(f));
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
