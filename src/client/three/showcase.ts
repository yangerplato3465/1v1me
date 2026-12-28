import {
  AmbientLight,
  AnimationMixer,
  Clock,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { GLTF_CHAMPIONS, loadChampionModel, type GltfChampionSpec } from './gltfChampion';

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
  const gltf = await loadChampionModel(spec);
  const group = cloneSkinned(gltf.scene) as Group;
  group.traverse((o) => {
    const mesh = o as Mesh;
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
