import { AnimationMixer, Group, type AnimationAction, type Mesh, type MeshStandardMaterial } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Vec } from '../../sim/math';
import { isUntargetable, type Unit } from '../../sim/world';
import type { ChampionDef } from '../../sim/defs';
import { modelHeight } from '../theme';
import { ModelBase, Stride, type ChampionLook } from './models';

/** Made in Blender (art/wayfinder.blend): metres, Y up, facing +Z, head top at about 1.8. */
const URL = `${import.meta.env.BASE_URL}models/wayfinder.glb`;
const FILE_HEIGHT = 1.8;
/** Clip times (seconds, 30 fps) where the hand lets go, lined up with the sim's release. */
const RELEASE = { Attack: 9 / 30, Cast: 8 / 30 };
/** Speed at which the Run clip's feet match the ground: the Wayfinder's base move speed. */
const RUN_SPEED = 325;

type Shot = keyof typeof RELEASE;
const CLIPS = ['Idle', 'Run', 'Attack', 'Cast', 'Death'] as const;
type ClipName = (typeof CLIPS)[number];

let asset: Promise<GLTF> | null = null;
/** Loads the file once; every Wayfinder on the field clones it. */
export const loadWayfinder = (): Promise<GLTF> => (asset ??= new GLTFLoader().loadAsync(URL));

/**
 * The Wayfinder from its Blender model. Idle and Run blend by speed; Attack and Cast are
 * driven by the windup and cast timers so the throw lands on the sim's release; Death plays
 * once and holds. Until the file loads the champion is simply not drawn.
 */
export class WayfinderModel extends ModelBase {
  private readonly stride = new Stride();
  private mixer: AnimationMixer | null = null;
  private actions: Partial<Record<ClipName, AnimationAction>> = {};
  private shot: { clip: Shot; t: number; cancelled: boolean } | null = null;
  private lastShot: Shot = 'Attack';
  private shotW = 0;
  private runW = 0;
  private deathT: number | null = null;
  private disposed = false;

  constructor(def: ChampionDef, look: ChampionLook) {
    super();
    const holder = new Group();
    holder.scale.setScalar(modelHeight(def) / FILE_HEIGHT);
    holder.rotation.y = Math.PI / 2; // the file faces +Z; champions face +X
    this.body.add(holder);
    loadWayfinder()
      .then((gltf) => {
        if (!this.disposed) this.attach(gltf, holder, look);
      })
      .catch((err) => console.error('Wayfinder model failed to load', err));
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
      if (material.name === 'Cape') material.color.setHex(look.main); // team color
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
    const ease = (from: number, to: number, rate: number) => from + (to - from) * Math.min(1, dt * rate);

    // Attack and Cast: scrub to the timer during the windup, then play out the follow-through.
    if (alive && unit.cast) {
      this.shot = { clip: 'Cast', t: (1 - unit.cast.remaining / unit.cast.total) * RELEASE.Cast, cancelled: false };
    } else if (alive && unit.windup) {
      this.shot = { clip: 'Attack', t: (1 - unit.windup.remaining / unit.windup.total) * RELEASE.Attack, cancelled: false };
    } else if (this.shot && !this.shot.cancelled) {
      // A windup that vanished well before release was cancelled: ease back out instead.
      if (this.shot.t < RELEASE[this.shot.clip] * 0.8) this.shot.cancelled = true;
      else this.shot.t += dt;
      const clip = a[this.shot.clip]?.getClip();
      if (clip && this.shot.t >= clip.duration) this.shot = null;
    }
    if (this.shot) this.lastShot = this.shot.clip;
    const shotting = !!this.shot && !this.shot.cancelled && alive;
    this.shotW = ease(this.shotW, shotting ? 1 : 0, 14);
    if (this.shotW < 0.01 && this.shot?.cancelled) this.shot = null;

    const moving = alive && !unit.cast && this.stride.speed > 40;
    this.runW = ease(this.runW, moving ? 1 : 0, 10);
    this.deathT = alive ? null : (this.deathT ?? 0) + dt;

    const dying = this.deathT !== null ? 1 : 0;
    const base = (1 - this.shotW) * (1 - dying);
    a.Idle?.setEffectiveWeight(base * (1 - this.runW));
    a.Run?.setEffectiveWeight(base * this.runW);
    if (a.Run) a.Run.timeScale = Math.min(1.6, Math.max(0.6, this.stride.speed / RUN_SPEED));
    for (const clip of ['Attack', 'Cast'] as const) {
      const action = a[clip];
      if (!action) continue;
      const mine = this.lastShot === clip;
      action.setEffectiveWeight(mine ? this.shotW * (1 - dying) : 0);
      if (mine && this.shot) action.time = Math.min(this.shot.t, action.getClip().duration - 1e-3);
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
