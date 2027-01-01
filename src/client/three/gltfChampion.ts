import { AnimationMixer, Group, Vector3, type AnimationAction, type Object3D, type Mesh, type MeshStandardMaterial } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Vec } from '../../sim/math';
import { evasionOf, isUntargetable, readiedOf, riteOf, sizeOf, type Unit } from '../../sim/world';
import type { ChampionDef } from '../../sim/defs';
import { retry } from '../retry';
import { modelHeight } from '../theme';
import { ModelBase, Stride, type ChampionLook } from './models';

const SHOTS = ['Attack', 'Cast', 'Rend'] as const;
type Shot = (typeof SHOTS)[number];
const CLIPS = ['Idle', 'Run', ...SHOTS, 'Dash', 'Ult', 'Spin', 'Guard', 'Death'] as const;
type ClipName = (typeof CLIPS)[number];

/** A champion modeled in Blender (art/*.blend) and exported to public/models as glTF. */
export interface GltfChampionSpec {
  /** File name under public/models. */
  file: string;
  /** Metres, Y up, facing +Z; the height of the head (or hat) top. */
  fileHeight: number;
  /** Clip times (seconds, 30 fps) where the blow lands, lined up with the sim's release. */
  release: Record<'Attack' | 'Cast', number> & { Rend?: number };
  /** The same for the Ult clip, if the file has one: it plays through the hold and lands here. */
  ultRelease?: number;
  /** Speed at which the Run clip's feet match the ground: the champion's base move speed. */
  runSpeed: number;
  /** The material that takes the team color. */
  teamMaterial: string;
  /** The bone at the business end of the weapon, for effects on it. */
  weaponBone?: string;
  /** Melee: how far in front of him the weapon (or fist) is as the blow lands, in the file's metres. */
  reach?: number;
}

/** Made in art/wayfinder.blend (tools/blender/wayfinder.py). */
export const WAYFINDER_MODEL: GltfChampionSpec = {
  file: 'wayfinder.glb',
  fileHeight: 1.8,
  release: { Attack: 9 / 30, Cast: 8 / 30 },
  runSpeed: 325,
  teamMaterial: 'Cape',
};

/** Made in art/exiledblade.blend (tools/blender/exiledblade.py). Its Dash clip plays during Sweeping Blade, its Ult clip during Last Breath. */
export const EXILED_BLADE_MODEL: GltfChampionSpec = {
  file: 'exiledblade.glb',
  // The Wayfinder's skeleton proportions; the hat brim rises above this.
  fileHeight: 1.85,
  release: { Attack: 9 / 30, Cast: 9 / 30 },
  ultRelease: 60 / 30,
  runSpeed: 345,
  teamMaterial: 'Scarf',
  reach: 1.69,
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
  reach: 0.94,
};

/** Made in art/crescentmaw.blend (tools/blender/crescentmaw.py). Spin is Crescent Reap, Rend is Savage Rend's flurry, Dash plays through Tearing Rush. */
export const CRESCENT_MAW_MODEL: GltfChampionSpec = {
  file: 'crescentmaw.glb',
  fileHeight: 1.96,
  release: { Attack: 9 / 30, Cast: 8 / 30, Rend: 6 / 30 },
  runSpeed: 345,
  teamMaterial: 'Sash',
  weaponBone: 'weapon',
  reach: 1.69,
};

/** Made in art/emberwarden.blend (tools/blender/emberwarden.py). Dash is the leap, Guard the wheeling staff of Ashen Guard, Spin its answer. */
export const EMBER_WARDEN_MODEL: GltfChampionSpec = {
  file: 'emberwarden.glb',
  fileHeight: 1.9,
  release: { Attack: 9 / 30, Cast: 8 / 30 },
  runSpeed: 350,
  teamMaterial: 'Cape',
  weaponBone: 'flame1', // the loader drops the dot from "flame.1"
  reach: 1.65,
};

/** Champions drawn from a Blender model, by champion id; the rest use the built-in ChampionModel. */
export const GLTF_CHAMPIONS: Record<string, GltfChampionSpec> = {
  wayfinder: WAYFINDER_MODEL,
  exiledblade: EXILED_BLADE_MODEL,
  ascendant: ASCENDANT_MODEL,
  veiledfist: VEILED_FIST_MODEL,
  crescentmaw: CRESCENT_MAW_MODEL,
  emberwarden: EMBER_WARDEN_MODEL,
};

const assets = new Map<string, Promise<GLTF>>();
/** Long enough for a slow phone connection. One that has died would otherwise keep us waiting forever. */
const DOWNLOAD_TIMEOUT_MS = 25_000;

async function download(file: string): Promise<GLTF> {
  const res = await fetch(`${import.meta.env.BASE_URL}models/${file}`, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await res.arrayBuffer(), '');
}

/** Loads each file under public/models once; everything drawn from it is a clone. */
export function loadModel(file: string): Promise<GLTF> {
  let asset = assets.get(file);
  if (!asset) {
    asset = retry(() => download(file));
    assets.set(file, asset);
    // Whoever needs it next starts over.
    asset.catch(() => assets.delete(file));
  }
  return asset;
}

/**
 * A champion from its Blender model. Idle and Run blend by speed; Attack and Cast are driven
 * by the windup and cast timers so the blow lands on the sim's release; Dash (if the file
 * has it) holds while dashing; Rend is an attack of its own; Spin plays once when told to
 * (`spin`), Guard loops while dodging; Ult follows the renderer's clock (`ult`); Death plays once and
 * holds. Until the file loads the champion is simply not drawn.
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
  private ultW = 0;
  private ultT = 0;
  private spinT: number | null = null;
  private spinW = 0;
  private guardW = 0;
  private guardT = 0;
  /** In mid-leap last frame, to bring the weapon down as it lands. */
  private leaping = false;
  /** The flurry under way is the three-strike one. */
  private furied = false;
  /** How big he is drawn, easing toward what his ultimate makes him. */
  private size = 1;
  private readonly holder = new Group();
  private readonly baseScale: number;
  private weapon: Object3D | null = null;
  private readonly weaponAt = new Vector3();
  private deathT: number | null = null;
  /** Shots fired so far in an artillery channel, to throw the arms up again for each. */
  private riteShots = 0;
  private disposed = false;

  constructor(
    private readonly spec: GltfChampionSpec,
    def: ChampionDef,
    look: ChampionLook,
  ) {
    super();
    const holder = this.holder;
    this.baseScale = modelHeight(def) / spec.fileHeight;
    holder.scale.setScalar(this.baseScale);
    holder.rotation.y = Math.PI / 2; // the file faces +Z; champions face +X
    this.body.add(holder);
    loadModel(spec.file)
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
    this.weapon = (this.spec.weaponBone && figure.getObjectByName(this.spec.weaponBone)) || null;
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

  override get reach(): number {
    return (this.spec.reach ?? 0) * this.baseScale * this.size;
  }

  /** Plays the whirl once, from the start. */
  spin(): void {
    if (this.actions.Spin) this.spinT = 0;
  }

  /** Where the weapon's business end is in the world, or null until the model has loaded. */
  weaponPos(): Vector3 | null {
    return this.weapon ? this.weapon.getWorldPosition(this.weaponAt) : null;
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.root.position.set(pos.x, 0, pos.y);
    this.root.rotation.y = -unit.facing;
    this.stride.step(pos, dt);
    this.size += (sizeOf(unit) - this.size) * Math.min(1, dt * 7);
    this.holder.scale.setScalar(this.baseScale * this.size);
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
      // Savage Rend has a windup of its own, and a clip to match.
      const readied = readiedOf(unit);
      const rend = !!a.Rend && !!readied && unit.def.abilities[readied.slot]?.kind === 'rend';
      const clip = rend ? 'Rend' : 'Attack';
      this.shot = { clip, t: (1 - unit.windup.remaining / unit.windup.total) * (release[clip] ?? 0), cancelled: false };
    } else if (alive && riteOf(unit)) {
      // Channeling artillery: he holds the cast's arms-up pose, dipping and rising with each shot.
      const { fired } = riteOf(unit)!;
      const t = this.shot?.clip === 'Cast' ? this.shot.t : 0;
      this.shot = { clip: 'Cast', t: fired > this.riteShots ? release.Cast * 0.45 : Math.min(release.Cast, t + dt * 0.9), cancelled: false };
      this.riteShots = fired;
    } else if (alive && this.leaping && !unit.dash) {
      // Down from the leap: the blow lands with him.
      this.shot = { clip: 'Attack', t: release.Attack * 0.85, cancelled: false };
      this.shotW = 1;
    } else if (this.shot && !this.shot.cancelled) {
      // A windup that vanished well before release was cancelled: ease back out instead.
      if (this.shot.t < (release[this.shot.clip] ?? 0) * 0.8) this.shot.cancelled = true;
      else this.shot.t += dt;
      const clip = a[this.shot.clip]?.getClip();
      if (clip && this.shot.t >= clip.duration) this.shot = null;
    }
    if (this.shot) this.lastShot = this.shot.clip;
    if (!riteOf(unit)) this.riteShots = 0;

    // The flurry has a third strike only with Fury behind it.
    const rending = unit.statuses.find((s) => s.kind === 'rending');
    if (this.shot?.clip === 'Rend' && this.shot.t > 0.4 && !(rending?.kind === 'rending' && rending.empowered) && !this.furied) this.shot = null;
    if (rending?.kind === 'rending') this.furied = rending.empowered;
    const follow = alive ? unit.dash?.follow : undefined;
    this.leaping = !!follow && unit.def.abilities[follow.slot]?.kind === 'leapStrike';

    // Dash: lunging through a Sweeping Blade.
    const dashing = alive && !!a.Dash && !!unit.dash;
    this.dashW = ease(this.dashW, dashing ? 1 : 0, 20);
    this.dashT = dashing ? this.dashT + dt : 0;

    // Spin and Guard take over the whole body.
    if (this.spinT !== null) this.spinT += dt;
    if (!alive || (this.spinT !== null && this.spinT >= (a.Spin?.getClip().duration ?? 0))) this.spinT = null;
    // Once the blade has gone round, whatever he does next takes over.
    if (this.spinT !== null && this.spinT > 0.35 && (unit.windup || unit.cast || dashing)) this.spinT = null;
    this.spinW = ease(this.spinW, this.spinT !== null ? 1 : 0, this.spinT !== null ? 40 : 14);
    const guarding = alive && !!a.Guard && !!evasionOf(unit) && !dashing;
    this.guardW = ease(this.guardW, guarding ? 1 : 0, 16);
    this.guardT += dt;

    const shotting = !!this.shot && !this.shot.cancelled && alive && !dashing;
    this.shotW = ease(this.shotW, shotting ? 1 : 0, 14);
    if (this.shotW < 0.01 && this.shot?.cancelled) this.shot = null;

    const moving = alive && !unit.cast && !dashing && this.stride.speed > 40;
    // Ult: held until the blow lands; the rest of the clip gives way to anything he does next.
    const land = this.spec.ultRelease ?? 0;
    const staged = alive && !!a.Ult && this.ult !== null && (this.ult < 1 || !(moving || dashing || unit.cast || unit.windup));
    if (staged) this.ultT = this.ult! < 1 ? this.ult! * land : land + this.ult! - 1;
    this.ultW = ease(this.ultW, staged ? 1 : 0, staged ? 32 : 12);
    this.runW = ease(this.runW, moving ? 1 : 0, 10);
    this.deathT = alive ? null : (this.deathT ?? 0) + dt;

    const dying = this.deathT !== null ? 1 : 0;
    const whole = (1 - this.ultW) * (1 - dying);
    const unspun = whole * (1 - this.spinW);
    const free = unspun * (1 - this.guardW);
    const base = (1 - this.shotW) * (1 - this.dashW) * free;
    a.Idle?.setEffectiveWeight(base * (1 - this.runW));
    a.Run?.setEffectiveWeight(base * this.runW);
    if (a.Run) a.Run.timeScale = Math.min(1.6, Math.max(0.6, this.stride.speed / this.spec.runSpeed));
    for (const clip of SHOTS) {
      const action = a[clip];
      if (!action) continue;
      const mine = this.lastShot === clip;
      action.setEffectiveWeight(mine ? this.shotW * (1 - this.dashW) * free : 0);
      if (mine && this.shot) action.time = Math.min(this.shot.t, action.getClip().duration - 1e-3);
    }
    if (a.Dash) {
      a.Dash.setEffectiveWeight(this.dashW * free);
      a.Dash.time = Math.min(this.dashT, a.Dash.getClip().duration - 1e-3);
    }
    if (a.Spin) {
      a.Spin.setEffectiveWeight(whole * this.spinW);
      if (this.spinT !== null) a.Spin.time = this.spinT;
    }
    if (a.Guard) {
      a.Guard.setEffectiveWeight(unspun * this.guardW);
      a.Guard.time = this.guardT % a.Guard.getClip().duration;
    }
    if (a.Ult) {
      a.Ult.setEffectiveWeight(this.ultW * (1 - dying));
      a.Ult.time = Math.min(this.ultT, a.Ult.getClip().duration - 1e-3);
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
