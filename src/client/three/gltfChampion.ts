import { AnimationMixer, Group, type AnimationAction, type Mesh, type MeshStandardMaterial } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Vec } from '../../sim/math';
import { isDisabled, isUntargetable, type Unit } from '../../sim/world';
import type { ChampionDef } from '../../sim/defs';
import { modelHeight } from '../theme';
import { ModelBase, Stride, type ChampionLook } from './models';

type Shot = 'Attack' | 'Cast';
const CLIPS = ['Idle', 'Run', 'Attack', 'Cast', 'Dash', 'Death'] as const;
type ClipName = (typeof CLIPS)[number];

/** A champion modeled in Blender (art/*.blend) and exported to public/models as glTF. */
export interface GltfChampionSpec {
  /** File name under public/models. */
  file: string;
  /** Metres, Y up, facing +Z; the height of the head (or hat) top. */
  fileHeight: number;
  /** Clip times (seconds, 30 fps) where the blow lands, lined up with the sim's release. */
  release: Record<Shot, number>;
  /** Speed at which the Run clip's feet match the ground: the champion's base move speed. */
  runSpeed: number;
  /** The material that takes the team color. */
  teamMaterial: string;
}

/** Made in art/wayfinder.blend (tools/blender/wayfinder.py). */
export const WAYFINDER_MODEL: GltfChampionSpec = {
  file: 'wayfinder.glb',
  fileHeight: 1.8,
  release: { Attack: 9 / 30, Cast: 8 / 30 },
  runSpeed: 325,
  teamMaterial: 'Cape',
};

/** Made in art/exiledblade.blend (tools/blender/exiledblade.py). Its Dash clip plays during Sweeping Blade and Last Breath. */
export const EXILED_BLADE_MODEL: GltfChampionSpec = {
  file: 'exiledblade.glb',
  // The Wayfinder's skeleton proportions; the hat brim rises above this.
  fileHeight: 1.85,
  release: { Attack: 9 / 30, Cast: 9 / 30 },
  runSpeed: 345,
  teamMaterial: 'Scarf',
};

/** Made in art/ascendant.blend (tools/blender/ascendant.py): no legs, it floats on an energy plume with orbiting shards. */
export const ASCENDANT_MODEL: GltfChampionSpec = {
  file: 'ascendant.glb',
  fileHeight: 1.96,
  release: { Attack: 9 / 30, Cast: 8 / 30 },
  runSpeed: 340,
  teamMaterial: 'Sash',
};

/** Made in art/veiledfist.blend (tools/blender/veiledfist.py), on Exiled Blade's skeleton: its Dash plays during the leaps and the kick. */
export const VEILED_FIST_MODEL: GltfChampionSpec = {
  file: 'veiledfist.glb',
  fileHeight: 1.94,
  release: { Attack: 9 / 30, Cast: 9 / 30 },
  runSpeed: 345,
  teamMaterial: 'Band',
};

/** Champions drawn from a Blender model, by champion id; the rest use the built-in ChampionModel. */
export const GLTF_CHAMPIONS: Record<string, GltfChampionSpec> = {
  wayfinder: WAYFINDER_MODEL,
  exiledblade: EXILED_BLADE_MODEL,
  ascendant: ASCENDANT_MODEL,
  veiledfist: VEILED_FIST_MODEL,
};

const assets = new Map<string, Promise<GLTF>>();
/** Loads each file once; every champion of that kind on the field clones it. */
export function loadChampionModel(spec: GltfChampionSpec): Promise<GLTF> {
  let asset = assets.get(spec.file);
  if (!asset) {
    asset = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${spec.file}`);
    assets.set(spec.file, asset);
  }
  return asset;
}

/**
 * A champion from its Blender model. Idle and Run blend by speed; Attack and Cast are driven
 * by the windup and cast timers so the blow lands on the sim's release; Dash (if the file
 * has it) holds while dashing or locked in an animation; Death plays once and holds. Until
 * the file loads the champion is simply not drawn.
 */
export class GltfChampionModel extends ModelBase {
  private readonly stride = new Stride();
  private mixer: AnimationMixer | null = null;
  private actions: Partial<Record<ClipName, AnimationAction>> = {};
  private shot: { clip: Shot; t: number; cancelled: boolean } | null = null;
  private lastShot: Shot = 'Attack';
  private shotW = 0;
  private runW = 0;
  private dashW = 0;
  private dashT = 0;
  private deathT: number | null = null;
  private disposed = false;

  constructor(
    private readonly spec: GltfChampionSpec,
    def: ChampionDef,
    look: ChampionLook,
  ) {
    super();
    const holder = new Group();
    holder.scale.setScalar(modelHeight(def) / spec.fileHeight);
    holder.rotation.y = Math.PI / 2; // the file faces +Z; champions face +X
    this.body.add(holder);
    loadChampionModel(spec)
      .then((gltf) => {
        if (!this.disposed) this.attach(gltf, holder, look);
      })
      .catch((err) => console.error(`${spec.file} failed to load`, err));
  }

  private attach(gltf: GLTF, holder: Group, look: ChampionLook): void {
    const figure = cloneSkinned(gltf.scene);
    figure.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // skinned bounds don't follow the animation
      const material = (mesh.material as MeshStandardMaterial).clone();
      if (material.name === this.spec.teamMaterial) material.color.setHex(look.main);
      mesh.material = this.adopt(material);
    });
    holder.add(figure);
    this.mixer = new AnimationMixer(figure);
    for (const name of CLIPS) {
      const clip = gltf.animations.find((c) => c.name === name);
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      // Only the loops run on the clock; the rest are posed by hand each frame.
      action.paused = name !== 'Idle' && name !== 'Run';
      action.setEffectiveWeight(name === 'Idle' ? 1 : 0);
      action.play();
      this.actions[name] = action;
    }
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.root.position.set(pos.x, 0, pos.y);
    this.root.rotation.y = -unit.facing;
    this.stride.step(pos, dt);
    if (this.mixer) this.animate(unit, alive, dt);
    const opacity = !alive ? 0.45 : isUntargetable(unit) ? 0.35 : 1;
    this.tick(dt, opacity, 0.08);
  }

  private animate(unit: Unit, alive: boolean, dt: number): void {
    const a = this.actions;
    const release = this.spec.release;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * Math.min(1, dt * rate);

    // Attack and Cast: scrub to the timer during the windup, then play out the follow-through.
    if (alive && unit.cast) {
      this.shot = { clip: 'Cast', t: (1 - unit.cast.remaining / unit.cast.total) * release.Cast, cancelled: false };
    } else if (alive && unit.windup) {
      this.shot = { clip: 'Attack', t: (1 - unit.windup.remaining / unit.windup.total) * release.Attack, cancelled: false };
    } else if (this.shot && !this.shot.cancelled) {
      // A windup that vanished well before release was cancelled: ease back out instead.
      if (this.shot.t < release[this.shot.clip] * 0.8) this.shot.cancelled = true;
      else this.shot.t += dt;
      const clip = a[this.shot.clip]?.getClip();
      if (clip && this.shot.t >= clip.duration) this.shot = null;
    }
    if (this.shot) this.lastShot = this.shot.clip;

    // Dash: lunging through a Sweeping Blade, or the Last Breath strike.
    const dashing = alive && !!a.Dash && (!!unit.dash || (isDisabled(unit) && unit.statuses.some((s) => s.kind === 'busy')));
    this.dashW = ease(this.dashW, dashing ? 1 : 0, 20);
    this.dashT = dashing ? this.dashT + dt : 0;

    const shotting = !!this.shot && !this.shot.cancelled && alive && !dashing;
    this.shotW = ease(this.shotW, shotting ? 1 : 0, 14);
    if (this.shotW < 0.01 && this.shot?.cancelled) this.shot = null;

    const moving = alive && !unit.cast && !dashing && this.stride.speed > 40;
    this.runW = ease(this.runW, moving ? 1 : 0, 10);
    this.deathT = alive ? null : (this.deathT ?? 0) + dt;

    const dying = this.deathT !== null ? 1 : 0;
    const base = (1 - this.shotW) * (1 - this.dashW) * (1 - dying);
    a.Idle?.setEffectiveWeight(base * (1 - this.runW));
    a.Run?.setEffectiveWeight(base * this.runW);
    if (a.Run) a.Run.timeScale = Math.min(1.6, Math.max(0.6, this.stride.speed / this.spec.runSpeed));
    for (const clip of ['Attack', 'Cast'] as const) {
      const action = a[clip];
      if (!action) continue;
      const mine = this.lastShot === clip;
      action.setEffectiveWeight(mine ? this.shotW * (1 - this.dashW) * (1 - dying) : 0);
      if (mine && this.shot) action.time = Math.min(this.shot.t, action.getClip().duration - 1e-3);
    }
    if (a.Dash) {
      a.Dash.setEffectiveWeight(this.dashW * (1 - dying));
      a.Dash.time = Math.min(this.dashT, a.Dash.getClip().duration - 1e-3);
    }
    if (a.Death) {
      a.Death.setEffectiveWeight(dying);
      if (this.deathT !== null) a.Death.time = Math.min(this.deathT, a.Death.getClip().duration - 1e-3);
    }
    this.mixer!.update(dt);
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    super.dispose();
  }
}
