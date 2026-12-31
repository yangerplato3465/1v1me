import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import type { Vec } from '../../sim/math';
import { isUntargetable, type Team, type Unit } from '../../sim/world';
import type { ChampionDef } from '../../sim/defs';
import { bodyRadius, modelHeight, teamColor, teamLight } from '../theme';

/** Geometries are shared between models of the same size and never change. */
const geometries = new Map<string, BufferGeometry>();
function geo<T extends BufferGeometry>(key: string, make: () => T): T {
  let g = geometries.get(key);
  if (!g) {
    g = make();
    geometries.set(key, g);
  }
  return g as T;
}

const SKIN = 0xe9c9a8;
const DARK = 0x23262b;
const STONE = 0x7d838b;
const STONE_DARK = 0x50565e;
const METAL = 0xb8c0c8;
const SHADOW_BODY = 0x2a1740;
const SHADOW_LIGHT = 0x4a2a6e;
const DEATH_MARK_COLOR = 0xff2e4d;
const HOVER_TINT = new Color(0xff3030);
const WHITE = new Color(0xffffff);

interface Tinted {
  material: MeshStandardMaterial;
  /** The material's own glow, which flashes and hovers add to. */
  emissive: Color;
}

/** What the renderer needs from a unit's 3D figure. */
export interface UnitModel {
  readonly root: Group;
  /** Hit flash and attack "pop", 0..1; they fade out on their own. */
  flash: number;
  pop: number;
  hovered: boolean;
  /** How far through its staged ultimate: 0 to 1 until the blow lands, then 1 + seconds since. Null when not in one. */
  ult: number | null;
  /** How far in front of it a melee attacker's weapon gets, in world units; 0 for the rest. */
  readonly reach: number;
  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void;
  dispose(): void;
}

/** Shared plumbing: owned materials, hit flash, hover glow, fading and the "pop" on hits. */
export abstract class ModelBase implements UnitModel {
  readonly root = new Group();
  /** Everything that scales and lies down with the unit; root only places and turns it. */
  protected readonly body = new Group();
  flash = 0;
  pop = 0;
  hovered = false;
  ult: number | null = null;
  get reach(): number {
    return 0;
  }
  private readonly tinted: Tinted[] = [];
  private opacity = 1;

  constructor() {
    this.root.add(this.body);
  }

  abstract update(unit: Unit, pos: Vec, alive: boolean, dt: number): void;

  /** A material this model owns, so its flash and fade don't touch other units. */
  protected mat(color: number, opts: { emissive?: number; emissiveIntensity?: number; metal?: number; rough?: number } = {}): MeshStandardMaterial {
    const material = new MeshStandardMaterial({
      color,
      flatShading: true,
      roughness: opts.rough ?? 0.75,
      metalness: opts.metal ?? 0.05,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 1,
    });
    return this.adopt(material);
  }

  /** Takes ownership of a material made elsewhere (e.g. loaded from a file) for flash, hover and fade. */
  protected adopt(material: MeshStandardMaterial): MeshStandardMaterial {
    this.tinted.push({ material, emissive: material.emissive.clone() });
    return material;
  }

  protected mesh(geometry: BufferGeometry, material: MeshStandardMaterial, parent: Group = this.body): Mesh {
    const m = new Mesh(geometry, material);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** Fades flash and pop, and applies them with hover and opacity to every owned material. */
  protected tick(dt: number, opacity: number, popScale: number): void {
    this.pop = Math.max(0, this.pop - dt * 6);
    this.flash = Math.max(0, this.flash - dt * 8);
    this.body.scale.setScalar(1 + this.pop * popScale);
    const transparent = opacity < 0.999;
    for (const t of this.tinted) {
      const m = t.material;
      m.emissive.copy(t.emissive);
      if (this.hovered) m.emissive.lerp(HOVER_TINT, 0.35);
      if (this.flash > 0) m.emissive.lerp(WHITE, this.flash * 0.7);
      if (m.transparent !== transparent || opacity !== this.opacity) {
        m.transparent = transparent;
        m.opacity = opacity;
        m.depthWrite = !transparent;
        m.needsUpdate = true;
      }
    }
    this.opacity = opacity;
  }

  dispose(): void {
    for (const t of this.tinted) t.material.dispose();
  }
}

/** Swing state shared by walkers: legs move while the unit covers ground. */
export class Stride {
  private last: Vec | null = null;
  phase = 0;
  speed = 0;

  step(pos: Vec, dt: number): void {
    if (this.last && dt > 0) {
      const moved = Math.hypot(pos.x - this.last.x, pos.y - this.last.y);
      // Smooth the measured speed so frame jitter doesn't twitch the legs.
      this.speed += (moved / dt - this.speed) * Math.min(1, dt * 12);
      this.phase += (moved / 55) * Math.PI;
    }
    this.last = { ...pos };
  }

  get swing(): number {
    return this.speed > 40 ? Math.sin(this.phase) : 0;
  }
}

export interface ChampionLook {
  main: number;
  light: number;
  /** Shadows: the owner's silhouette in violet, with red eyes. */
  shadow?: boolean;
}

/**
 * A champion: legs, a tunic in team color, head, and two arms. Ranged champions carry a
 * glowing focus in the attacking hand; melee champions wear arm blades. The attacking arm
 * draws back through the windup and snaps forward on release.
 */
export class ChampionModel extends ModelBase {
  private readonly attackArm = new Group();
  private readonly offArm = new Group();
  private readonly legs: Group[] = [];
  private readonly focus: Mesh | null = null;
  private readonly focusMat: MeshStandardMaterial | null = null;
  private readonly stride = new Stride();
  private readonly ranged: boolean;
  private readonly r: number;
  private fall = 0;
  /** Its arm blades, held straight out. */
  override get reach(): number {
    return this.ranged ? 0 : this.r * 1.8;
  }

  constructor(def: ChampionDef, look: ChampionLook) {
    super();
    const r = (this.r = bodyRadius(def));
    const h = modelHeight(def);
    this.ranged = def.attackProjectileSpeed > 0;
    const k = `${r.toFixed(2)}`;
    const melee = !this.ranged;

    const cloth = this.mat(look.main, { rough: 0.85 });
    const trim = this.mat(look.light, { rough: 0.6 });
    const dark = this.mat(look.shadow ? SHADOW_BODY : DARK, { rough: 0.9 });
    const skin = this.mat(look.shadow ? SHADOW_LIGHT : SKIN, { rough: 0.8 });

    // Legs, hinged at the hip so they can swing.
    for (const side of [-1, 1]) {
      const leg = new Group();
      leg.position.set(0, r * 0.9, side * r * 0.28);
      this.mesh(geo(`leg${k}`, () => new CylinderGeometry(r * 0.17, r * 0.14, r * 0.9, 6).translate(0, -r * 0.45, 0)), dark, leg);
      this.mesh(geo(`boot${k}`, () => new BoxGeometry(r * 0.42, r * 0.18, r * 0.3).translate(r * 0.08, -r * 0.86, 0)), cloth, leg);
      this.body.add(leg);
      this.legs.push(leg);
    }
    // Torso: a tunic flaring toward the hem, belt, and shoulders.
    this.mesh(geo(`torso${k}`, () => new CylinderGeometry(r * 0.48, r * 0.62, r * 1.05, 8).translate(0, r * 1.38, 0)), cloth);
    this.mesh(geo(`belt${k}`, () => new CylinderGeometry(r * 0.56, r * 0.56, r * 0.12, 8).translate(0, r * 1.0, 0)), dark);
    this.mesh(geo(`shoulders${k}`, () => new BoxGeometry(r * 0.62, r * 0.28, r * 1.25).translate(0, r * 1.86, 0)), trim);
    // Head, with a crest that tells the two kits apart: a swept hood for ranged, a horned helm for melee.
    this.mesh(geo(`head${k}`, () => new SphereGeometry(r * 0.36, 10, 8).translate(0, h - r * 0.4, 0)), skin);
    if (melee) {
      this.mesh(geo(`helm${k}`, () => new SphereGeometry(r * 0.4, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, h - r * 0.36, 0)), dark);
      for (const side of [-1, 1]) {
        const horn = this.mesh(geo(`horn${k}`, () => new ConeGeometry(r * 0.08, r * 0.5, 5)), trim);
        horn.position.set(-r * 0.1, h - r * 0.05, side * r * 0.3);
        horn.rotation.set(side * 0.5, 0, 0.5);
      }
      const visor = this.mesh(geo(`visor${k}`, () => new BoxGeometry(r * 0.06, r * 0.08, r * 0.42)), this.mat(DEATH_MARK_COLOR, { emissive: DEATH_MARK_COLOR, emissiveIntensity: 0.9 }));
      visor.position.set(r * 0.34, h - r * 0.42, 0);
    } else {
      this.mesh(geo(`hood${k}`, () => new ConeGeometry(r * 0.42, r * 0.55, 8).rotateZ(Math.PI * 0.62).translate(-r * 0.18, h - r * 0.18, 0)), trim);
      if (look.shadow) {
        for (const side of [-1, 1]) {
          const eye = this.mesh(geo(`eye${k}`, () => new SphereGeometry(r * 0.06, 6, 4)), this.mat(DEATH_MARK_COLOR, { emissive: DEATH_MARK_COLOR }));
          eye.position.set(r * 0.32, h - r * 0.4, side * r * 0.13);
        }
      }
    }

    // Arms hang from the shoulders; rotating a pivot about Z swings the arm forward (+X).
    for (const [arm, side] of [[this.attackArm, 1], [this.offArm, -1]] as const) {
      arm.position.set(0, r * 1.86, side * r * 0.66);
      this.mesh(geo(`arm${k}`, () => new CylinderGeometry(r * 0.12, r * 0.1, r * 0.85, 6).translate(0, -r * 0.42, 0)), cloth, arm);
      this.mesh(geo(`hand${k}`, () => new SphereGeometry(r * 0.13, 6, 4).translate(0, -r * 0.88, 0)), skin, arm);
      if (melee) {
        // Arm blades: long, thin, angled out past the fist.
        const blade = this.mesh(geo(`blade${k}`, () => new BoxGeometry(r * 0.08, r * 1.1, r * 0.04).translate(0, -r * 1.25, 0)), this.mat(METAL, { metal: 0.8, rough: 0.3 }), arm);
        blade.rotation.z = 0.25;
      }
      this.body.add(arm);
    }
    if (this.ranged) {
      // A floating focus in the attacking hand that charges during casts.
      this.focusMat = this.mat(look.light, { emissive: look.light, emissiveIntensity: 0.6 });
      this.focus = this.mesh(geo(`focus${k}`, () => new OctahedronGeometry(r * 0.2)), this.focusMat, this.attackArm);
      this.focus.position.set(r * 0.12, -r * 1.05, 0);
      // A gauntlet on the off hand.
      this.mesh(geo(`gauntlet${k}`, () => new CylinderGeometry(r * 0.16, r * 0.16, r * 0.3, 6).translate(0, -r * 0.7, 0)), trim, this.offArm);
    }
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.root.position.set(pos.x, 0, pos.y);
    this.root.rotation.y = -unit.facing;
    this.stride.step(pos, dt);
    const swing = alive && !unit.cast ? this.stride.swing : 0;
    this.legs[0].rotation.z = swing * 0.6;
    this.legs[1].rotation.z = -swing * 0.6;

    // Attack: draw back through the windup, then the pop throws it forward.
    let attack = 0.15 + swing * 0.35;
    let off = 0.1 - swing * 0.35;
    if (unit.windup) {
      const k = 1 - unit.windup.remaining / unit.windup.total;
      attack = this.ranged ? 0.3 + 1.2 * k : -0.4 - 1.6 * k;
    } else if (this.pop > 0) {
      attack = this.ranged ? 1.5 : 1.6 * this.pop;
    }
    if (unit.cast) {
      // Both hands forward while channeling.
      attack = 1.35;
      off = 1.2;
    }
    this.attackArm.rotation.z = attack;
    this.offArm.rotation.z = off;
    if (this.focus && this.focusMat) {
      const charge = unit.cast ? 1 - unit.cast.remaining / unit.cast.total : 0;
      this.focus.scale.setScalar(1 + charge * 1.4);
      this.focus.rotation.y += dt * 3;
      this.focusMat.emissiveIntensity = 0.6 + charge * 1.6;
    }

    // Dead champions keel over and go grey until they respawn.
    this.fall += ((alive ? 0 : 1) - this.fall) * Math.min(1, dt * 8);
    this.body.rotation.x = this.fall * (Math.PI / 2) * 0.95;
    this.body.position.y = this.fall * this.r * 0.4;
    const opacity = !alive ? 0.45 : isUntargetable(unit) ? 0.35 : 1;
    this.tick(dt, opacity, 0.08);
  }

  /** Poses a shadow copy: standing where it is, turned like its owner, fading out. */
  pose(pos: Vec, facing: number, opacity: number, dt: number): void {
    this.root.position.set(pos.x, 0, pos.y);
    this.root.rotation.y = -facing;
    this.attackArm.rotation.z = 0.15;
    this.offArm.rotation.z = 0.1;
    this.tick(dt, opacity, 0);
  }
}

/** A lane minion: short and stocky like LoL's, with a shape per type: a sword-bearer, a robed caster, or a cannon cart. */
export class MinionModel extends ModelBase {
  private readonly stride = new Stride();
  private readonly orb: Mesh | null = null;
  private readonly r: number;
  private t = Math.random() * 10;
  private readonly melee: boolean;
  override get reach(): number {
    return this.melee ? this.r * 0.9 : 0;
  }

  constructor(def: ChampionDef, team: Team) {
    super();
    this.melee = def.attackProjectileSpeed <= 0;
    const r = (this.r = bodyRadius(def));
    const k = r.toFixed(2);
    const main = this.mat(teamColor(team));
    const light = this.mat(teamLight(team));
    const dark = this.mat(DARK);
    if (def.id === 'minion-siege') {
      const wood = this.mat(0x6b4f33);
      this.mesh(geo(`cart${k}`, () => new BoxGeometry(r * 1.9, r * 0.7, r * 1.3).translate(0, r * 0.62, 0)), main);
      this.mesh(geo(`deck${k}`, () => new BoxGeometry(r * 2.0, r * 0.12, r * 1.4).translate(0, r * 1.02, 0)), wood);
      for (const [x, z] of [[-0.6, -0.72], [0.6, -0.72], [-0.6, 0.72], [0.6, 0.72]]) {
        const wheel = this.mesh(geo(`wheel${k}`, () => new CylinderGeometry(r * 0.32, r * 0.32, r * 0.14, 10).rotateX(Math.PI / 2)), dark);
        wheel.position.set(x * r, r * 0.32, z * r);
      }
      const barrel = this.mesh(geo(`barrel${k}`, () => new CylinderGeometry(r * 0.2, r * 0.26, r * 1.4, 10).rotateZ(Math.PI / 2 - 0.25)), this.mat(0x3a3f45, { metal: 0.6, rough: 0.4 }));
      barrel.position.set(r * 0.35, r * 1.35, 0);
      this.mesh(geo(`siegeband${k}`, () => new TorusGeometry(r * 0.26, r * 0.05, 4, 10).rotateY(Math.PI / 2).translate(r * 0.9, r * 1.53, 0)), light);
      return;
    }
    const caster = def.id === 'minion-caster';
    if (caster) {
      // A robe, with an orb floating by the casting hand.
      this.mesh(geo(`robe${k}`, () => new ConeGeometry(r * 0.85, r * 1.4, 8).translate(0, r * 0.7, 0)), main);
      const orbMat = this.mat(teamLight(team), { emissive: teamLight(team), emissiveIntensity: 0.8 });
      this.orb = this.mesh(geo(`orb${k}`, () => new SphereGeometry(r * 0.28, 8, 6)), orbMat);
      this.orb.position.set(r * 0.75, r * 1.05, r * 0.7);
    } else {
      this.mesh(geo(`mbody${k}`, () => new CapsuleGeometry(r * 0.7, r * 0.1, 4, 8).translate(0, r * 0.75, 0)), main);
      // Shield on the off side, sword on the other.
      this.mesh(geo(`shield${k}`, () => new BoxGeometry(r * 0.14, r * 0.9, r * 0.8).translate(r * 0.25, r * 0.75, -r * 0.95)), light);
      this.mesh(geo(`sword${k}`, () => new BoxGeometry(r * 0.14, r * 1.2, r * 0.1).rotateZ(-0.6).translate(r * 0.6, r * 1.0, r * 0.95)), this.mat(METAL, { metal: 0.8, rough: 0.3 }));
    }
    this.mesh(geo(`mhead${k}`, () => new SphereGeometry(r * 0.42, 8, 6).translate(0, r * 1.38, 0)), light);
    if (caster) this.mesh(geo(`hat${k}`, () => new ConeGeometry(r * 0.5, r * 0.6, 8).translate(0, r * 1.75, 0)), main);
    else this.mesh(geo(`mhelm${k}`, () => new SphereGeometry(r * 0.45, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, r * 1.42, 0)), dark);
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.t += dt;
    this.stride.step(pos, dt);
    this.root.visible = alive;
    this.root.position.set(pos.x, 0, pos.y);
    this.root.rotation.y = -unit.facing;
    // A waddle while walking, a lean into each swing.
    const bob = Math.abs(this.stride.swing) * this.r * 0.12;
    this.body.position.y = bob;
    this.body.rotation.z = unit.windup ? -0.25 * (1 - unit.windup.remaining / unit.windup.total) : this.pop * 0.3;
    if (this.orb) this.orb.position.y = this.r * (1.05 + 0.1 * Math.sin(this.t * 3));
    this.tick(dt, 1, 0.08);
  }
}

/** A turret: stone pedestal and tower with a team band, under a crystal that charges before each shot. */
export class TurretModel extends ModelBase {
  private readonly crystal: Mesh;
  private readonly crystalMat: MeshStandardMaterial;
  private readonly tower = new Group();
  private t = 0;
  /** Height of the crystal's center, where shots and the aggro beam come from. */
  readonly crystalHeight: number;

  constructor(def: ChampionDef, team: Team) {
    super();
    const r = bodyRadius(def);
    const k = r.toFixed(2);
    const stone = this.mat(STONE);
    const stoneDark = this.mat(STONE_DARK);
    const band = this.mat(teamColor(team), { emissive: teamColor(team), emissiveIntensity: 0.25 });
    this.mesh(geo(`tbase${k}`, () => new CylinderGeometry(r * 1.35, r * 1.5, r * 0.45, 10).translate(0, r * 0.22, 0)), stoneDark);
    this.body.add(this.tower);
    this.mesh(geo(`tshaft${k}`, () => new CylinderGeometry(r * 0.62, r * 0.92, r * 3.2, 8).translate(0, r * 2.05, 0)), stone, this.tower);
    this.mesh(geo(`tband${k}`, () => new CylinderGeometry(r * 0.78, r * 0.8, r * 0.28, 8).translate(0, r * 2.2, 0)), band, this.tower);
    this.mesh(geo(`tcap${k}`, () => new CylinderGeometry(r * 0.95, r * 0.6, r * 0.45, 8).translate(0, r * 3.85, 0)), stoneDark, this.tower);
    // Prongs that cradle the crystal.
    for (let i = 0; i < 4; i++) {
      const prong = this.mesh(geo(`tprong${k}`, () => new BoxGeometry(r * 0.16, r * 0.9, r * 0.16)), stone, this.tower);
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      prong.position.set(Math.cos(a) * r * 0.62, r * 4.4, Math.sin(a) * r * 0.62);
      prong.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
    }
    this.crystalHeight = modelHeight(def) - r * 0.6;
    this.crystalMat = this.mat(teamLight(team), { emissive: teamColor(team), emissiveIntensity: 0.6, rough: 0.2 });
    this.crystal = this.mesh(geo(`tcrystal${k}`, () => new OctahedronGeometry(r * 0.45).scale(1, 1.6, 1)), this.crystalMat, this.tower);
    this.crystal.position.y = this.crystalHeight;
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.t += dt;
    this.root.position.set(pos.x, 0, pos.y);
    // Destroyed: only the pedestal is left.
    this.tower.visible = alive;
    const charge = unit.windup ? 1 - unit.windup.remaining / unit.windup.total : 0;
    this.crystal.rotation.y += dt * (0.8 + charge * 6);
    this.crystal.position.y = this.crystalHeight + Math.sin(this.t * 1.5) * 6;
    this.crystal.scale.setScalar(1 + charge * 0.3);
    this.crystalMat.emissiveIntensity = 0.6 + charge * 2.4;
    this.tick(dt, 1, 0.02);
  }
}

/** Champion palette by team. */
export const championLook = (team: Team): ChampionLook => ({ main: teamColor(team), light: teamLight(team) });
export const shadowLook: ChampionLook = { main: SHADOW_BODY, light: SHADOW_LIGHT, shadow: true };
