import { t } from './i18n';
import { Container, Graphics, Text } from 'pixi.js';
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  PCFShadowMap,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { MISSILE_HEIGHT, SUMMONER_IDS, UNIT_DEFS, atRank } from '../sim/defs';
import { add, angleOf, dist, lerpVec, normalize, scale, segmentCircleHit, sub, type Vec } from '../sim/math';
import { seesPoint } from '../sim/sight';
import { brushAt } from '../sim/terrain';
import {
  attackRangeOf,
  chargedRange,
  chargingOf,
  isAirborne,
  dominusOf,
  evasionOf,
  grandmasterOf,
  hasFury,
  lastBreathOf,
  masteryReady,
  readiedOf,
  isChampion,
  isStunned,
  recastOf,
  potionOf, riteOf,
  isMinion,
  isStructure,
  isWard,
  ignoresAbilities,
  leapGoal,
  shieldOf,
  stormStacks,
  type GameView,
  type Projectile,
  type Shadow,
  type SimEvent,
  type Team,
  type Unit,
  type WindWall,
  type Zone,
} from '../sim/world';
import type { Camera } from './camera';
import { COMBAT_SOUNDS, CombatSfx } from './combatSfx';
import type { Aimer, MarkerKind } from './controls';
import { barOrder, makeBar, type UnitBar } from './overlay';
import { BRUSH_SEEN } from './three/brush';
import { buildMap, type MapScene } from './three/map';
import { SightFog } from './three/sightFog';
import { ARCANE_COLOR, FLUX_GOLD, MARK_COLOR, ULT_COLOR, MissileView, type MissileLook } from './three/missiles';
import { ChampionModel, MinionModel, championLook, shadowLook, type UnitModel } from './three/models';
import { TURRET_FILE, TurretModel } from './three/turretModel';
import { WardModel } from './three/wardModel';
import { GLTF_CHAMPIONS, GltfChampionModel, loadModel } from './three/gltfChampion';
import { GroundPainter } from './three/painter';
import type { BrawlState } from './three/brawl';
import { Lunge } from './three/lunge';
import { RITE_CHEST } from './three/ults';
import { Vfx, type UnitFxState } from './three/vfx';
import { SoundBank } from './soundBank';
import { SpellSfx } from './spellSfx';
import { COLORS, FONT, SUMMONER_COLORS, teamColor, teamLight, unitHeight } from './theme';

/** Combat text starts this high above a unit's feet. */
const FLOAT_HEIGHT = 250;
/** Space above a model's top before its health bar, in world units. */
const BAR_LIFT = 20;
const MARKER_SECONDS = 0.45;
const SPARK_SECONDS = 0.3;
const FLOAT_SECONDS = 0.9;
const BLINK_TRAIL_SECONDS = 0.35;
const SHADOW_COLOR = 0x2a1740;
const DEATH_MARK_COLOR = 0xff2e4d;
/** Where an artillery shot will land: a thin ring, blue for your side's and red for theirs, as in LoL. */
const RITE_FRIENDLY = 0x59c8ff;
const RITE_HOSTILE = 0xff5a33;
/** Seconds the ring showing an artillery channel's reach takes to run out to full range. */
const RITE_REACH_SECONDS = 1;
/** Skyline Barrage flies low, so its burning edge is where it hits. */
const BARRAGE_HEIGHT = 20;
/** Where a blow meets a body: this share of its height out from the middle, or this far for a turret. */
const BODY_DEPTH = 0.08;
const TURRET_BODY = 80;
/** Rune Orb is a big ball: a little higher than other missiles, so it clears the floor. */
const ORB_HEIGHT = 50;
const SLASH_SECONDS = 0.3;
const WIND_COLOR = 0xcfe8ff;
/** How high a knocked-up unit rises at the top of its arc, in world units. */
const AIRBORNE_LIFT = 120;
/** Scratch space for tipping a unit held in Last Breath. */
const SLUMP = new Quaternion();
const MIDDLE = new Vector3();
/** Enemy turret range shows up when you come this close to it. */
const TURRET_RING_NOTICE = 450;
/** Auto-attacks and bolts fly at about chest height. */
const ATTACK_HEIGHT = 90;
const BACKGROUND = 0x0d1a12;
const STUN_COLOR = 0xffe066;
/** The monk's golden ki: Echo Strike's mark and Thunder Stomp. */
const KI_COLOR = 0xffb347;
/** The crocodile's blade, his Fury, and the warden's fire. */
const BRONZE_COLOR = 0xffc46b;
const FURY_COLOR = 0xff4a2e;
const EMBER_COLOR = 0xff8a2f;
/** Highest a leap rises, in world units. */
const LEAP_LIFT = 130;
/** What color a missile comes apart in when it ends without hitting anyone. */
const FIZZLE_COLORS: Partial<Record<MissileLook, number>> = {
  arcane: 0xffbf3f,
  orb: FLUX_GOLD,
  shock: ARCANE_COLOR,
  sonic: 0xffb347,
  tornado: 0xcfe8ff,
  skillshot: 0xcfe8ff,
  barrage: ULT_COLOR,
};

/** Spells that leave the hands with a flash, by champion and slot. */
const MUZZLES: Record<string, Partial<Record<string, { color: number; scale: number }>>> = {
  wayfinder: { Q: { color: 0xffbf3f, scale: 1 }, W: { color: FLUX_GOLD, scale: 1.1 } },
  ascendant: { E: { color: ARCANE_COLOR, scale: 1 } },
};

/** Each champion's spell color, for its hits and bursts. */
const FX_COLORS: Record<string, number> = { wayfinder: 0x6fe3ff, exiledblade: WIND_COLOR, ascendant: ARCANE_COLOR, veiledfist: KI_COLOR, crescentmaw: BRONZE_COLOR, emberwarden: EMBER_COLOR };

interface ClickMarker {
  pos: Vec;
  color: number;
  age: number;
}

interface Spark {
  pos: Vec;
  color: number;
  age: number;
}

interface SlashRing {
  pos: Vec;
  radius: number;
  color: number;
  age: number;
}

/** Where a missile was last drawn, so it can be seen through to where it really ended. */
interface MissileSeen {
  p: Projectile;
  at: Vec;
  height: number;
  heading: number;
}

/**
 * A missile the sim is done with, still flying on screen to where it ended: into the body
 * it hit, or to the end of its range. The sim calls the hit at the edge of the target's
 * hitbox, a tick before the frame shows it there, so without this a hit would vanish short
 * of the body and look like a miss.
 */
interface MissileEnding {
  view: MissileView;
  from: Vec;
  to: Vec;
  h0: number;
  h1: number;
  heading: number;
  speed: number;
  length: number;
  travelled: number;
  /** It hit someone; otherwise it fizzles where it stops. */
  hit: boolean;
}

interface BlinkTrail {
  from: Vec;
  to: Vec;
  color: number;
  age: number;
}

interface FloatingText {
  text: Text;
  pos: Vec;
  drift: number;
  age: number;
}

/** Where to draw things this frame: offline these interpolate between ticks, online between snapshots. */
export type RenderPos = (u: Unit) => Vec;
export type ProjectilePos = (p: Projectile) => Vec;
export type ShadowPos = (s: Shadow) => Vec;

/**
 * Draws the game: the 3D world with three.js (map, units, missiles, and rings and aim
 * indicators painted on the floor), and on top of it a Pixi overlay for what LoL keeps
 * flat on the screen: health bars, combat text, hit sparks and turret beams.
 */
export class Renderer {
  readonly scene = new Scene();
  private readonly sun = new DirectionalLight(0xfff1d6, 2.6);
  private readonly map: MapScene;
  private readonly fog = new SightFog();
  private readonly painter = new GroundPainter();
  private readonly vfx = new Vfx();
  private readonly bufferSize = new Vector2();
  private readonly models = new Map<number, UnitModel>();
  /** Models of units that got out of sight or left the match, fading out. */
  private leaving: UnitModel[] = [];
  /** Every champion seen so far, as it was last: whose hit it was that came out of the dark. */
  private readonly met = new Map<number, Unit>();
  /** Whether someone else plays this champion by touch, which shows next to the name. */
  byTouch: (unitId: number) => boolean = () => false;
  /** How high off the ground each unit was drawn last. */
  readonly lifts = new Map<number, number>();
  private readonly shadowModels = new Map<number, ChampionModel>();
  private readonly missiles = new Map<number, MissileView>();
  private readonly missilesSeen = new Map<number, MissileSeen>();
  private endings: MissileEnding[] = [];
  /** Screen-space overlay layers. */
  private readonly bars = new Container();
  private readonly air = new Graphics();
  private readonly texts = new Container();
  private readonly unitBars = new Map<number, UnitBar>();
  private markers: ClickMarker[] = [];
  private sparks: Spark[] = [];
  private blinks: BlinkTrail[] = [];
  private slashes: SlashRing[] = [];
  /** The step each melee attacker is taking into its blow, and where it stood last frame. */
  private readonly lunges = new Map<number, Lunge>();
  private readonly lastAt = new Map<number, Vec>();
  private floats: FloatingText[] = [];
  /** How far each leaping unit had to go when it took off. */
  private readonly leaps = new Map<number, number>();
  /** Seconds each channeling unit has been at it, smoothed between sim ticks. */
  private readonly channeling = new Map<number, number>();

  private readonly spellSfx: SpellSfx;
  private readonly combatSfx: CombatSfx;

  constructor(
    private readonly gl: WebGLRenderer,
    overlay: Container,
    private readonly world: GameView,
    private readonly camera: Camera,
    /** How you're aiming: the mouse's or the touch controls'. */
    public aimer: Aimer,
    private readonly playerId: number,
    /** The lower graphics setting: blobs instead of the sun's shadows. */
    private low = false,
  ) {
    const bank = new SoundBank([...SUMMONER_IDS, ...COMBAT_SOUNDS.map((id) => `combat/${id}`)]);
    this.spellSfx = new SpellSfx(bank);
    this.combatSfx = new CombatSfx(bank, world, playerId, this.met);
    // Start fetching the models before anyone spawns.
    for (const file of [TURRET_FILE, ...Object.values(GLTF_CHAMPIONS).map((spec) => spec.file)]) void loadModel(file).catch(() => {});
    gl.shadowMap.enabled = !low;
    gl.shadowMap.type = PCFShadowMap;
    gl.toneMapping = ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.05;
    this.scene.background = new Color(BACKGROUND);
    this.scene.fog = new Fog(BACKGROUND, 4500, 9000);

    this.scene.add(new HemisphereLight(0xcfe3ff, 0x2a3a2a, 1.4));
    // The sun hangs high toward the top of the screen and casts soft shadows down it. Its
    // shadow box follows the camera, so it only needs to cover what's on screen.
    const sun = this.sun;
    sun.castShadow = !low;
    sun.shadow.mapSize.set(2048, 2048);
    const box = 2200;
    Object.assign(sun.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 100, far: 6000 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 2;
    this.scene.add(sun, sun.target);

    this.map = buildMap(gl.capabilities.getMaxAnisotropy());
    this.scene.add(this.map.root, this.painter.mesh, this.vfx.root);
    const warm = new Group().add(this.vfx.ults.warmUp(), this.vfx.gales.warmUp());
    this.scene.add(warm);
    warm.traverse((o) => (o.frustumCulled = false));
    gl.compile(this.scene, this.camera.three);
    // Compiled isn't enough: the graphics card finishes the job on the first real draw.
    gl.render(this.scene, this.camera.three);
    warm.removeFromParent();
    this.vfx.gales.onCut = (victim) => {
      const model = this.models.get(victim);
      if (model) model.flash = 0.8;
      const u = this.world.units.get(victim);
      if (u) this.combatSfx.moment('exiledblade', 'R', 'cut', u.pos);
    };
    this.vfx.gales.onSlam = (pos) => this.combatSfx.moment('exiledblade', 'R', 'slam', pos);
    this.bars.sortableChildren = true;
    overlay.addChild(this.bars, this.air, this.texts);
  }

  /** In the middle of a match. Without the sun's shadows every material would have to be compiled again, so they only go blank. */
  lowerGraphics(): void {
    this.low = true;
    this.gl.shadowMap.autoUpdate = false;
    this.sun.shadow.intensity = 0;
  }

  addMarker(pos: Vec, kind: MarkerKind): void {
    this.markers.push({ pos: { ...pos }, color: kind === 'move' ? COLORS.moveMarker : COLORS.attackMarker, age: 0 });
  }

  handleEvent(ev: SimEvent): void {
    this.combatSfx.handle(ev);
    switch (ev.type) {
      case 'damage': {
        const model = this.models.get(ev.targetId);
        if (model) {
          model.flash = 1;
          model.pop = 1;
        }
        const attacker = this.world.units.get(ev.sourceId) ?? this.met.get(ev.sourceId);
        const victim = this.world.units.get(ev.targetId);
        const chest = victim ? unitHeight(victim) * 0.55 : ATTACK_HEIGHT;
        const shown = this.hitFx(ev, attacker, chest);
        // Like LoL, only show numbers for damage you deal or take; the minion war stays quiet.
        if (ev.sourceId !== this.playerId && ev.targetId !== this.playerId) {
          if (!shown) this.sparks.push({ pos: { ...ev.pos }, color: COLORS.muted, age: SPARK_SECONDS * 0.4 });
          break;
        }
        const color = ev.detonation
          ? FLUX_GOLD
          : ev.source !== 'attack'
            ? 0x8fd0ff
            : ev.targetId === this.playerId
              ? 0xff6b6b
              : COLORS.text;
        if (!shown) this.sparks.push({ pos: { ...ev.pos }, color, age: 0 });
        this.float(String(Math.round(ev.amount)), ev.pos, color, ev.detonation ? 32 : ev.source !== 'attack' ? 28 : 24);
        break;
      }
      case 'marked': {
        const u = this.world.units.get(ev.unitId);
        if (!u) break;
        const sonic = u.statuses.some((st) => st.kind === 'sonicMark' && st.sourceId === ev.sourceId);
        if (sonic) {
          this.vfx.sonicHit(u.pos, unitHeight(u) * 0.55, u.def.radius);
          this.float(t().floats.marked, u.pos, KI_COLOR, 18);
        } else {
          this.vfx.fluxHit(u.pos, unitHeight(u) * 0.6, u.def.radius);
          this.float(t().floats.marked, u.pos, FLUX_GOLD, 18);
        }
        break;
      }
      case 'resonate': {
        const target = this.world.units.get(ev.targetId);
        const h = target ? unitHeight(target) * 0.55 : ATTACK_HEIGHT;
        this.vfx.resonate(target?.pos ?? ev.pos, h, target?.def.radius ?? 60);
        break;
      }
      case 'blink': {
        const u = this.world.units.get(ev.unitId);
        this.vfx.blink(ev.from, ev.to, u ? unitHeight(u) * 0.55 : ATTACK_HEIGHT, !!ev.flash);
        break;
      }
      case 'summoner': {
        const u = this.world.units.get(ev.unitId);
        const target = ev.targetId === null ? undefined : this.world.units.get(ev.targetId);
        const color = SUMMONER_COLORS[ev.spell];
        if (u) this.spellSfx.cast(u.id, ev.spell, u.pos, this.world.units.get(this.playerId)?.pos ?? u.pos);
        if (u && target) {
          const h = unitHeight(target);
          if (ev.spell === 'ignite') this.vfx.ignite(u.pos, target.pos, h * 0.55);
          else this.vfx.exhaust(u.pos, target.pos, h * 0.55, h, target.def.radius);
          this.float(ev.spell === 'ignite' ? t().floats.ignite : t().floats.exhaust, target.pos, color, 20);
        } else if (u && ev.spell === 'heal') {
          this.float(`+${Math.round(ev.amount)}`, u.pos, color, 24);
          this.vfx.heal(u.pos, unitHeight(u));
        } else if (u && ev.spell === 'barrier') {
          this.vfx.barrier(u.pos, unitHeight(u));
        }
        break;
      }
      case 'swap': {
        this.blinks.push({ from: ev.from, to: ev.to, color: MARK_COLOR, age: 0 });
        this.sparks.push({ pos: ev.from, color: MARK_COLOR, age: 0 }, { pos: ev.to, color: MARK_COLOR, age: 0 });
        break;
      }
      case 'slash': {
        const u = this.world.units.get(ev.unitId);
        this.slashes.push({ pos: ev.pos, radius: ev.radius, color: u ? teamLight(u.team) : COLORS.text, age: 0 });
        const kind = u && ev.slot && u.def.abilities[ev.slot]?.kind;
        if (u && kind === 'cull') this.vfx.brawl.reap(ev.pos, ev.radius, u.facing, unitHeight(u), !!ev.empowered);
        else if (u && (kind === 'counterStrike' || kind === 'grandmaster')) this.vfx.brawl.fireWheel(ev.pos, ev.radius, u.facing, unitHeight(u), kind === 'grandmaster' || !!ev.empowered);
        else this.vfx.burst(ev.pos, ev.radius, this.fxColor(u));
        break;
      }
      case 'dodged': {
        const u = this.world.units.get(ev.unitId);
        if (!u) break;
        this.vfx.brawl.dodge(ev.pos, unitHeight(u) * 0.55, this.world.units.get(ev.attackerId)?.pos ?? null);
        if (ev.unitId === this.playerId || ev.attackerId === this.playerId) this.float(t().floats.dodged, ev.pos, COLORS.muted, 20);
        break;
      }
      case 'healed': {
        const u = this.world.units.get(ev.unitId);
        if (!u) break;
        this.vfx.brawl.heal(u.pos, unitHeight(u));
        if (ev.unitId === this.playerId && ev.amount >= 1) this.float(`+${Math.round(ev.amount)}`, u.pos, SUMMONER_COLORS.heal, 22);
        break;
      }
      case 'beam': {
        const u = this.world.units.get(ev.unitId);
        this.vfx.beam(ev.pos, ev.dir, ev.range, ev.width, u ? unitHeight(u) * 0.62 : ATTACK_HEIGHT);
        break;
      }
      case 'zoneBurst':
        if (ev.kind === 'rite') this.vfx.ults.riteBurst(ev.pos, ev.radius);
        else this.vfx.eyeBurst(ev.pos, ev.radius, ev.centerRadius);
        break;
      case 'stunned': {
        const u = this.world.units.get(ev.unitId);
        if (!u) break;
        this.vfx.stunBurst(u.pos, unitHeight(u) + 20);
        if (isChampion(u)) this.float(t().floats.stunned, u.pos, STUN_COLOR, 22);
        break;
      }
      case 'manaSurge': {
        const u = this.world.units.get(ev.unitId);
        if (u && ev.unitId === this.playerId) this.float(`+${Math.round(ev.amount)}`, u.pos, ARCANE_COLOR, 18);
        break;
      }
      case 'thrust': {
        const u = this.world.units.get(ev.unitId);
        this.vfx.thrust(ev.pos, ev.dir, ev.range, ev.width, u ? unitHeight(u) * 0.5 : ATTACK_HEIGHT);
        break;
      }
      case 'knockup': {
        const u = this.world.units.get(ev.unitId);
        // Last Breath holding someone who is already up needs no second notice.
        if (u && isChampion(u) && this.vfx.gales.lift(u.id) === null) this.float(t().floats.airborne, u.pos, WIND_COLOR, 22);
        break;
      }
      case 'blocked':
        this.vfx.windBlock(ev.pos, MISSILE_HEIGHT + 30);
        break;
      case 'flowShield': {
        const u = this.world.units.get(ev.unitId);
        if (u) {
          this.sparks.push({ pos: { ...u.pos }, color: WIND_COLOR, age: 0 });
          if (ev.unitId === this.playerId) this.float(`${t().floats.shield} ${Math.round(ev.amount)}`, u.pos, WIND_COLOR, 20);
        }
        break;
      }
      case 'lastBreath': {
        const u = this.world.units.get(ev.unitId);
        const foe = this.world.units.get(ev.targetId);
        if (u && foe) this.vfx.gales.start(u.id, foe.id, ev.from, ev.to, { ...foe.pos }, unitHeight(u), unitHeight(foe), this.lifts.get(foe.id) ?? 0, ev.seconds);
        break;
      }
      case 'potion': {
        const u = this.world.units.get(ev.unitId);
        if (u) this.slashes.push({ pos: { ...u.pos }, radius: u.def.radius + 30, color: COLORS.hpAlly, age: 0 });
        break;
      }
      case 'wardPlaced': {
        const u = this.world.units.get(ev.unitId);
        if (u) this.slashes.push({ pos: { ...ev.pos }, radius: 70, color: teamLight(u.team), age: 0 });
        break;
      }
      case 'levelUp': {
        const u = this.world.units.get(ev.unitId);
        if (!u) break;
        if (ev.unitId === this.playerId) this.float(`${t().floats.level} ${ev.level}`, u.pos, COLORS.gold, 28);
        this.slashes.push({ pos: { ...u.pos }, radius: u.def.radius + 60, color: COLORS.gold, age: 0 });
        break;
      }
      case 'deathMarked': {
        const u = this.world.units.get(ev.unitId);
        if (u) this.float(t().floats.marked.toUpperCase(), u.pos, DEATH_MARK_COLOR, 26);
        break;
      }
      case 'attackFired': {
        const model = this.models.get(ev.unitId);
        if (model) model.pop = Math.max(model.pop, 0.5);
        // Melee swings have no missile, so show the cut on the target.
        const attacker = this.world.units.get(ev.unitId);
        const target = this.world.units.get(ev.targetId);
        if (attacker && target && attacker.def.attackProjectileSpeed <= 0) {
          this.sparks.push({ pos: { ...target.pos }, color: teamLight(attacker.team), age: 0 });
        }
        break;
      }
      case 'castFired': {
        const model = this.models.get(ev.unitId);
        if (model) model.pop = Math.max(model.pop, 0.5);
        const u = this.world.units.get(ev.unitId);
        const muzzle = u && MUZZLES[u.def.id]?.[ev.slot];
        if (u && isBarrage(u, ev.slot)) this.vfx.ults.barrageRelease(u.id, ev.pos, ev.dir, unitHeight(u) * 0.55);
        // Each artillery shot leaves his chest.
        if (u && u.def.abilities[ev.slot]?.kind === 'rite') this.vfx.ults.riteLaunch(ev.pos, unitHeight(u) * RITE_CHEST, ev.dir);
        const fired = u?.def.abilities[ev.slot];
        const kind = fired?.kind;
        if (model instanceof GltfChampionModel && (kind === 'cull' || kind === 'counterStrike')) model.spin();
        if (u && fired?.kind === 'dominus') this.vfx.brawl.awaken(ev.pos, unitHeight(u), fired.radius);
        if (u && muzzle) this.vfx.muzzle(ev.pos, ev.dir, unitHeight(u) * 0.55, muzzle.color, muzzle.scale);
        break;
      }
      case 'attackCanceled':
        if (ev.unitId === this.playerId) {
          const u = this.world.units.get(ev.unitId);
          if (u) this.float(t().floats.cancel, u.pos, COLORS.muted, 16);
        }
        break;
      case 'skillshotExpired':
        // The missile flies on to this point and comes apart there (see endingOf).
        break;
      case 'death':
        if (ev.kind === 'champion') this.float(ev.unitId === this.playerId ? 'SLAIN' : 'KILL', ev.pos, COLORS.gold, 40);
        else if (ev.kind === 'turret') this.float('TURRET DESTROYED', ev.pos, COLORS.gold, 34);
        if (ev.killerId === this.playerId && ev.kind !== 'champion') this.float(`+${ev.bounty}g`, ev.pos, COLORS.gold, 20);
        break;
      default:
        break;
    }
  }

  render(renderPos: RenderPos, projectilePos: ProjectilePos, shadowPos: ShadowPos, dt: number): void {
    // The sun's shadow box follows the view.
    const target = { x: this.camera.x, y: this.camera.y };
    this.sun.target.position.set(target.x, 0, target.y);
    this.sun.position.set(target.x - 700, 2600, target.y - 1500);
    const player = this.world.units.get(this.playerId);
    this.fog.update(this.gl, this.world, this.myTeam, renderPos, dt);
    const around = player && this.world.isAlive(player) ? brushAt(player.pos) : -1;
    this.map.update(
      dt,
      [...this.world.units.values()].filter((u) => !ignoresAbilities(u) && this.world.isAlive(u)).map((u) => ({ id: u.id, pos: renderPos(u) })),
      this.fog.brush.map((lit, i) => (i === around ? BRUSH_SEEN.inside : BRUSH_SEEN.watched * lit)),
    );

    this.drawGroundFx(renderPos, projectilePos, shadowPos, dt);
    this.drawUnits(renderPos, dt);
    this.drawShadows(shadowPos, dt);
    this.vfx.walls(this.world.walls, dt);
    this.drawMissiles(renderPos, projectilePos, dt);
    this.drawAir(renderPos, dt);
    this.drawFloats(dt);
    this.combatSfx.update();
    this.vfx.update(dt, this.camera.three, this.gl.getDrawingBufferSize(this.bufferSize).y);
    this.gl.render(this.scene, this.camera.three);
  }

  // --- floor: rings, range circles, aim lanes, click markers --------------

  private drawGroundFx(renderPos: RenderPos, projectilePos: ProjectilePos, shadowPos: ShadowPos, dt: number): void {
    const g = this.painter.clear();
    const player = this.world.units.get(this.playerId);
    const playerAlive = !!player && this.world.isAlive(player);

    // Enemy turret range, once you get close, brighter when it is shooting you.
    if (player && playerAlive) {
      const pp = renderPos(player);
      for (const t of this.world.units.values()) {
        if (!isStructure(t) || t.team === player.team || !this.world.isAlive(t)) continue;
        const reach = t.def.attackRange + t.def.radius + player.def.radius;
        const gap = dist(pp, t.pos) - reach;
        if (gap > TURRET_RING_NOTICE) continue;
        const onMe = t.order.kind === 'attack' && t.order.targetId === player.id;
        const alpha = onMe ? 0.9 : 0.25 + 0.45 * Math.min(1, 1 - gap / TURRET_RING_NOTICE);
        g.ring(t.pos, reach, onMe ? 10 : 7, COLORS.red, alpha);
      }
    }

    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
    for (const u of this.world.units.values()) {
      if (!this.world.isAlive(u)) continue;
      const p = renderPos(u);
      const hovered = this.aimer.hoverId === u.id;
      if (this.low && !isStructure(u)) g.disc(p, u.def.radius * 0.9, 0x000000, 0.3);
      // Selection ring under champions, and under whatever enemy the cursor is on.
      if (isChampion(u) || hovered) g.ring(p, u.def.radius + 6, hovered ? 8 : 5, teamColor(u.team), 0.9);
      const deathMark = u.statuses.find((st) => st.kind === 'deathMark');
      if (deathMark) {
        // Tightens as the detonation approaches.
        g.ring(p, u.def.radius + 10 + deathMark.remaining * 18, 7, DEATH_MARK_COLOR, 0.6 + 0.4 * pulse);
      }
      // The edge of what Sunken Tyrant scours, and of what Ashen Guard is about to strike.
      const tyrant = dominusOf(u);
      const scour = tyrant && u.def.abilities[tyrant.slot];
      if (scour?.kind === 'dominus') g.disc(p, scour.radius, 0xc9862f, 0.07).ring(p, scour.radius, 6, 0xe3a24a, 0.4 + 0.15 * pulse);
      const guard = evasionOf(u);
      const answer = guard && u.def.abilities[guard.slot];
      if (guard && answer?.kind === 'counterStrike') {
        const k = Math.min(1, guard.elapsed / answer.duration);
        g.disc(p, answer.radius * k, EMBER_COLOR, 0.08).ring(p, answer.radius, 5 + 3 * k, EMBER_COLOR, 0.3 + 0.5 * k);
      }
      if (u.statuses.some((st) => st.kind === 'armorShred')) g.ring(p, u.def.radius + 16, 5, FURY_COLOR, 0.35 + 0.35 * pulse);
      if (shieldOf(u) > 0) g.disc(p, u.def.radius + 4, SUMMONER_COLORS.barrier, 0.15).ring(p, u.def.radius + 4, 6, SUMMONER_COLORS.barrier, 0.85);
      if (u.statuses.some((st) => st.kind === 'tempestMark')) g.ring(p, u.def.radius + 8, 5, KI_COLOR, 0.45);
      if (potionOf(u)) g.ring(p, u.def.radius + 4, 4, COLORS.hpAlly, 0.3 + 0.3 * pulse);
      if (u.statuses.some((st) => st.kind === 'omnivamp')) g.ring(p, u.def.radius + 10 + pulse * 3, 6, 0xff5a5a, 0.7);
      // An artillery channel: a ring runs out from him to the edge of his reach.
      const channel = riteOf(u);
      const artillery = channel && u.def.abilities[channel.slot];
      if (channel && artillery?.kind === 'rite') {
        const since = (this.channeling.get(u.id) ?? channel.elapsed) + dt;
        this.channeling.set(u.id, Math.abs(since - channel.elapsed) > 0.15 ? channel.elapsed : since);
        const out = Math.min(1, since / RITE_REACH_SECONDS);
        const color = u.team === player?.team ? RITE_FRIENDLY : RITE_HOSTILE;
        g.ring(p, u.def.radius + (artillery.range - u.def.radius) * out, 12, color, 0.85 - 0.35 * out);
      } else this.channeling.delete(u.id);
    }

    // Your Echo Strike recast: a tether to the mark it would dash to.
    if (player && playerAlive) {
      const mark = recastOf(player, 'Q');
      const marked = mark?.targetId != null ? this.world.units.get(mark.targetId) : undefined;
      if (marked && this.world.isAlive(marked)) g.line(renderPos(player), renderPos(marked), 5, KI_COLOR, 0.35 + 0.25 * pulse, true);
    }

    // Blasts on their way down: both teams see where they will land, filling up until they do.
    for (const z of this.world.zones) this.drawZone(g, z);
    this.vfx.zones(
      this.world.zones.filter((z) => z.kind === 'eye').map((z) => ({ id: z.id, pos: z.pos, radius: z.radius, centerRadius: z.centerRadius, k: 1 - Math.max(0, z.remaining) / Math.max(1e-6, z.total) })),
      dt,
    );

    // Artillery shots fly from their caster to that spot.
    this.vfx.ults.shots(
      this.world.zones
        .filter((z) => z.kind === 'rite')
        .map((z) => {
          const owner = this.world.units.get(z.ownerId);
          return { id: z.id, from: z.from, pos: z.pos, h: owner ? unitHeight(owner) * RITE_CHEST : ATTACK_HEIGHT, k: 1 - Math.max(0, z.remaining) / Math.max(1e-6, z.total), total: z.total };
        }),
      dt,
    );

    // A charged beam let go: both teams see the lane it is about to strike, brightening until it fires.
    for (const u of this.world.units.values()) {
      const pulseAbility = u.cast && u.def.abilities[u.cast.slot];
      if (!u.cast || pulseAbility?.kind !== 'arcanopulse' || !this.world.isAlive(u)) continue;
      const k = 1 - u.cast.remaining / Math.max(1e-6, u.cast.total);
      const reach = u.cast.range ?? pulseAbility.maxRange;
      drawLane(g, renderPos(u), u.cast.dir, reach, pulseAbility.width, ARCANE_COLOR, 0.06 + 0.2 * k, 0.35 + 0.55 * k);
      g.line(renderPos(u), add(renderPos(u), scale(u.cast.dir, reach)), 4 + 6 * k, 0xe8fbff, 0.3 + 0.6 * k, true);
    }

    // Each skillshot's shadow on the floor, as wide as it hits: where it really is, under the
    // glowing missile. Dodge the shadow, not the glow.
    for (const p of this.world.projectiles) {
      // (The barrage burns so low and so wide that it needs none.)
      if (p.kind !== 'skillshot' || this.missiles.get(p.id)?.look === 'barrage') continue;
      g.disc(projectilePos(p), p.width / 2, 0x000000, 0.22);
    }

    if (player && playerAlive) {
      const pp = renderPos(player);
      // The whirlwind is ready: a faint ring at its reach, as LoL shows it.
      const tempest = Object.values(player.def.abilities).find((a) => a?.kind === 'steelTempest');
      if (tempest?.kind === 'steelTempest' && stormStacks(player) >= tempest.stacksForTornado) g.ring(pp, tempest.tornado.range, 4, WIND_COLOR, 0.22 + 0.08 * pulse);
      if (this.aimer.attackMoveArmed) g.ring(pp, attackRangeOf(player) + player.def.radius, 5, 0xffffff, 0.45);
      // A ward or Flash being dragged: how far it reaches, and where it goes.
      const placing = this.aimer.placing;
      if (placing) {
        g.ring(pp, placing.range, 5, 0x5fb8ff, 0.6).line(pp, placing.at, 5, 0x5fb8ff, 0.5);
        g.disc(placing.at, placing.radius, 0x5fb8ff, 0.3).ring(placing.at, placing.radius, 5, 0x5fb8ff, 0.9);
      }
      const slot = this.aimer.aiming;
      const myShadows = this.world.shadows.filter((sh) => sh.ownerId === player.id);
      const mimicking = slot && player.def.shadowMimics?.includes(slot) ? myShadows : [];
      const aimed = slot && player.def.abilities[slot];
      const mouse = this.aimer.aimPoint;
      const dir = normalize(sub(mouse, pp));
      const color = slot === 'R' ? ULT_COLOR : 0x5fb8ff;
      const charge = chargingOf(player);
      const chargeAbility = charge && player.def.abilities[charge.slot];
      const rite = riteOf(player);
      const riteAbility = rite && player.def.abilities[rite.slot];
      if (chargeAbility?.kind === 'arcanopulse' && (dir.x !== 0 || dir.y !== 0)) {
        // The beam grows with the charge, up to its full length (outlined).
        drawLane(g, pp, dir, chargeAbility.maxRange, chargeAbility.width, ARCANE_COLOR, 0.04, 0.3);
        drawLane(g, pp, dir, chargedRange(player, chargeAbility), chargeAbility.width, ARCANE_COLOR, 0.25, 0.95);
      } else if (riteAbility?.kind === 'rite') {
        const offset = sub(mouse, pp);
        const d = Math.hypot(offset.x, offset.y);
        const at = d > riteAbility.range ? add(pp, scale(offset, riteAbility.range / d)) : mouse;
        const ready = rite!.nextShotIn <= 0;
        g.disc(at, riteAbility.radius, RITE_FRIENDLY, ready ? 0.12 : 0.04).ring(at, riteAbility.radius, 5, RITE_FRIENDLY, ready ? 0.95 : 0.4);
      } else if (aimed?.kind === 'eye') {
        const offset = sub(mouse, pp);
        const d = Math.hypot(offset.x, offset.y);
        const at = d > aimed.range ? add(pp, scale(offset, aimed.range / d)) : mouse;
        g.ring(pp, aimed.range, 5, color, 0.5);
        g.disc(at, aimed.radius, color, 0.12).ring(at, aimed.radius, 5, color, 0.85).ring(at, aimed.centerRadius, 4, color, 0.6);
      } else if (aimed?.kind === 'sonicWave' && (dir.x !== 0 || dir.y !== 0)) {
        drawLane(g, pp, dir, aimed.range, aimed.width, color, 0.22, 0.9);
      } else if (aimed?.kind === 'safeguard') {
        g.ring(pp, aimed.range, 5, color, 0.6);
        const ally = leapGoal(this.world, player, aimed, mouse);
        if (ally) {
          const ap = renderPos(ally);
          g.line(pp, ap, 6, color, 0.6).ring(ap, ally.def.radius + 12, 8, color, 0.9);
        } else {
          g.ring(pp, player.def.radius + 14, 8, color, 0.9); // shields himself
        }
      } else if (aimed?.kind === 'tempest') {
        g.disc(pp, aimed.radius, color, 0.12).ring(pp, aimed.radius, 5, color, 0.8);
      } else if (aimed?.kind === 'dragonsRage') {
        g.ring(pp, aimed.range, 5, ULT_COLOR, 0.6);
        const target = [...this.world.units.values()]
          .filter((u) => u.team !== player.team && isChampion(u) && this.world.isAlive(u))
          .sort((a, b) => dist(mouse, a.pos) - dist(mouse, b.pos))[0];
        if (target && dist(mouse, target.pos) <= 250 + target.def.radius) {
          const tp = renderPos(target);
          const d = normalize(sub(tp, pp));
          g.ring(tp, target.def.radius + 12, 8, ULT_COLOR, 0.9);
          drawLane(g, tp, d, aimed.knockDistance, aimed.collisionRadius * 2, ULT_COLOR, 0.12, 0.6);
        }
      } else if (aimed?.kind === 'rite') {
        g.ring(pp, Math.min(aimed.range, 2400), 6, ULT_COLOR, 0.35);
      } else if (aimed?.kind === 'skillshot' && (dir.x !== 0 || dir.y !== 0)) {
        drawLane(g, pp, dir, aimed.range, aimed.width, color, 0.22, 0.9);
        for (const sh of mimicking) {
          const sp = shadowPos(sh);
          const d = normalize(sub(mouse, sp));
          if (d.x || d.y) drawLane(g, sp, d, aimed.range, aimed.width, MARK_COLOR, 0.14, 0.6);
        }
      } else if (aimed?.kind === 'area') {
        g.disc(pp, aimed.radius, color, 0.12).ring(pp, aimed.radius, 5, color, 0.8);
        for (const sh of mimicking) {
          const sp = shadowPos(sh);
          const r = aimed.shadowRadius ?? aimed.radius;
          g.disc(sp, r, MARK_COLOR, 0.1).ring(sp, r, 5, MARK_COLOR, 0.6);
        }
      } else if (aimed && (aimed.kind === 'shadow' || aimed.kind === 'deathMark') && myShadows.some((sh) => sh.slot === slot && !sh.swapped)) {
        // Recast: show the swap.
        const sh = myShadows.find((x) => x.slot === slot && !x.swapped)!;
        const sp = shadowPos(sh);
        g.line(pp, sp, 6, MARK_COLOR, 0.7).ring(sp, player.def.radius, 5, MARK_COLOR, 0.9);
      } else if (aimed?.kind === 'shadow') {
        const dest = add(pp, scale(dir, Math.min(aimed.range, dist(pp, mouse))));
        g.line(pp, dest, 5, MARK_COLOR, 0.6);
        g.disc(dest, player.def.radius, SHADOW_COLOR, 0.35).ring(dest, player.def.radius, 5, MARK_COLOR, 0.9);
      } else if (aimed?.kind === 'deathMark') {
        g.ring(pp, aimed.range, 5, DEATH_MARK_COLOR, 0.6);
        const target = [...this.world.units.values()]
          .filter((u) => u.team !== player.team && this.world.isAlive(u) && dist(pp, u.pos) <= aimed.range)
          .sort((a, b) => dist(mouse, a.pos) - dist(mouse, b.pos))[0];
        if (target && dist(mouse, target.pos) <= 250 + target.def.radius) g.ring(renderPos(target), target.def.radius + 12, 8, DEATH_MARK_COLOR, 0.9);
      } else if (aimed?.kind === 'steelTempest' && (dir.x !== 0 || dir.y !== 0)) {
        if (player.dash?.sweep) {
          g.disc(pp, aimed.dashRadius, color, 0.12).ring(pp, aimed.dashRadius, 5, color, 0.8);
        } else if (stormStacks(player) >= aimed.stacksForTornado) {
          drawLane(g, pp, dir, aimed.tornado.range, aimed.tornado.width, WIND_COLOR, 0.22, 0.9);
        } else {
          drawLane(g, pp, dir, aimed.range, aimed.width, color, 0.22, 0.9);
        }
      } else if (aimed?.kind === 'windWall' && (dir.x !== 0 || dir.y !== 0)) {
        const width = atRank(aimed.width, Math.max(1, player.ranks[slot!]));
        const center = add(pp, scale(dir, aimed.distance));
        const half = scale({ x: -dir.y, y: dir.x }, width / 2);
        g.line(add(center, half), sub(center, half), 18, WIND_COLOR, 0.75, true);
      } else if (aimed?.kind === 'sweepingBlade' || aimed?.kind === 'lastBreath') {
        g.ring(pp, aimed.range, 5, aimed.kind === 'lastBreath' ? ULT_COLOR : color, 0.6);
        const target = [...this.world.units.values()]
          .filter(
            (u) =>
              u.team !== player.team &&
              this.world.isAlive(u) &&
              !isStructure(u) &&
              dist(pp, u.pos) <= aimed.range &&
              (aimed.kind === 'lastBreath'
                ? isChampion(u) && isAirborne(u)
                : !u.statuses.some((st) => st.kind === 'sweptBy' && st.sourceId === player.id)),
          )
          .sort((a, b) => dist(mouse, a.pos) - dist(mouse, b.pos))[0];
        if (target && (aimed.kind === 'lastBreath' || dist(mouse, target.pos) <= 250 + target.def.radius)) {
          const tp = renderPos(target);
          g.ring(tp, target.def.radius + 12, 8, aimed.kind === 'lastBreath' ? ULT_COLOR : color, 0.9);
          if (aimed.kind === 'sweepingBlade') {
            const d = normalize(sub(tp, pp));
            g.line(pp, add(pp, scale(d, aimed.dashDistance)), 6, color, 0.6);
          }
        }
      } else if (aimed?.kind === 'slice' && (dir.x !== 0 || dir.y !== 0)) {
        drawLane(g, pp, dir, aimed.dashDistance, player.def.radius * 2, hasFury(player) && recastOf(player, slot!) ? FURY_COLOR : color, 0.22, 0.9);
      } else if (aimed?.kind === 'leapStrike') {
        g.ring(pp, aimed.range, 5, color, 0.6);
        const target = leapGoal(this.world, player, aimed, mouse);
        if (target) {
          const tp = renderPos(target);
          g.line(pp, tp, 6, color, 0.6).ring(tp, target.def.radius + 12, 8, color, 0.9);
        }
      } else if (aimed?.kind === 'blink') {
        const dest = add(pp, scale(dir, Math.min(aimed.range, dist(pp, mouse))));
        g.ring(pp, aimed.range, 5, color, 0.6);
        g.disc(dest, player.def.radius, color, 0.25).ring(dest, player.def.radius, 5, color, 0.9);
        if (aimed.bolt) g.ring(dest, aimed.bolt.range, 3, color, 0.2);
      }
    }

    this.slashes = this.slashes.filter((r) => (r.age += dt) < SLASH_SECONDS);
    for (const r of this.slashes) {
      const t = r.age / SLASH_SECONDS;
      // Out to the edge at once, then it holds there: its outside is exactly how far it hit.
      const reach = r.radius * (0.7 + 0.3 * Math.min(1, t / 0.2));
      const width = 7 * (1 - t) + 4;
      g.ring(r.pos, reach - width / 2, width, r.color, 0.9 * Math.min(1, 2 * (1 - t)));
    }

    this.blinks = this.blinks.filter((b) => (b.age += dt) < BLINK_TRAIL_SECONDS);
    for (const b of this.blinks) {
      const t = b.age / BLINK_TRAIL_SECONDS;
      g.line(b.from, b.to, 24 * (1 - t), b.color, 0.5 * (1 - t), true);
    }

    this.markers = this.markers.filter((m) => (m.age += dt) < MARKER_SECONDS);
    for (const m of this.markers) {
      const t = m.age / MARKER_SECONDS;
      const r = 10 + 30 * (1 - t);
      g.ring(m.pos, r, 6, m.color, 1 - t);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const outer = add(m.pos, scale({ x: Math.cos(a), y: Math.sin(a) }, r + 16));
        const inner = add(m.pos, scale({ x: Math.cos(a), y: Math.sin(a) }, r + 5));
        g.line(outer, inner, 6, m.color, 1 - t, true);
      }
    }
    g.flush();
  }

  // --- units --------------------------------------------------------------

  /** A blast's landing spot: an outline, and a fill that grows as it nears. */
  private drawZone(g: GroundPainter, z: Zone): void {
    const k = 1 - Math.max(0, z.remaining) / Math.max(1e-6, z.total);
    if (z.kind === 'rite') {
      // Just the ring, on the edge of where it hits; the shot coming down is the timer.
      const color = z.team === this.world.units.get(this.playerId)?.team ? RITE_FRIENDLY : RITE_HOSTILE;
      g.disc(z.pos, z.radius, color, 0.07).ring(z.pos, z.radius - 3, 7, color, Math.min(1, k * 8));
      return;
    }
    const color = 0x9fe2ff;
    g.disc(z.pos, z.radius * k, color, 0.18).ring(z.pos, z.radius, 5, color, 0.75);
    if (z.centerRadius > 0) g.ring(z.pos, z.centerRadius, 3, color, 0.45);
  }

  /** A melee attacker steps into its blow, so the weapon meets the target at any range. */
  private stepIn(u: Unit, model: UnitModel, at: Vec, alive: boolean, renderPos: RenderPos, dt: number): void {
    if (model.reach <= 0) return;
    let lunge = this.lunges.get(u.id);
    if (!lunge) this.lunges.set(u.id, (lunge = new Lunge()));
    const flurry = u.statuses.find((s) => s.kind === 'rending');
    const target = this.world.units.get(u.windup?.targetId ?? (flurry?.kind === 'rending' ? flurry.targetId : -1));
    const last = this.lastAt.get(u.id) ?? at;
    this.lastAt.set(u.id, { ...at });
    const step = lunge.step(
      at,
      {
        windup: u.windup ? 1 - u.windup.remaining / Math.max(1e-6, u.windup.total) : null,
        flurry: !!flurry,
        target: target ? renderPos(target) : null,
        body: target ? (isStructure(target) ? TURRET_BODY : unitHeight(target) * BODY_DEPTH) : 0,
        reach: model.reach,
        moving: dist(last, at) > 40 * dt,
        busy: !alive || !!u.dash || !!u.cast || isStunned(u) || isAirborne(u),
      },
      dt,
    );
    model.root.position.x += step.x;
    model.root.position.z += step.y;
  }

  private get myTeam(): Team {
    return this.world.units.get(this.playerId)?.team ?? 'blue';
  }

  private drawUnits(renderPos: RenderPos, dt: number): void {
    this.leaving = this.leaving.filter((model) => {
      if (model.leave(dt)) return true;
      model.root.removeFromParent();
      model.dispose();
      return false;
    });
    for (const [id, model] of this.models) {
      if (this.world.units.has(id)) continue;
      this.leaving.push(model);
      this.models.delete(id);
      this.lifts.delete(id);
      this.leaps.delete(id);
      this.lunges.delete(id);
      this.lastAt.delete(id);
      this.vfx.brawl.forget(id);
      this.unitBars.get(id)?.root.destroy({ children: true });
      this.unitBars.delete(id);
    }
    const myTeam = this.myTeam;
    const gales = this.vfx.gales;
    for (const g of gales.running()) {
      const u = this.world.units.get(g.caster);
      const foe = this.world.units.get(g.victim);
      if (!u || !foe) continue;
      const status = lastBreathOf(u);
      const air = foe.statuses.find((s) => s.kind === 'airborne');
      // Online each side's status comes at its own time: go by your own, it's when you can act again.
      const left = (foe.id === this.playerId ? air : status)?.remaining ?? 0;
      // It may also run out a moment before the last frames have played, or the landing itself kill.
      const holds = this.world.isAlive(u) && (g.left < 0.3 || (!!status && this.world.isAlive(foe)));
      gales.track(g.caster, renderPos(u), renderPos(foe), holds, !!air, left);
    }
    // Held by one whose event hasn't been played yet: stay put until it takes over.
    const waiting = new Set<number>();
    for (const u of this.world.units.values()) {
      const held = lastBreathOf(u);
      if (held && gales.pose(u.id) === null) waiting.add(held.targetId);
    }
    for (const u of this.world.units.values()) {
      if (isChampion(u)) this.met.set(u.id, u);
      let model = this.models.get(u.id);
      if (!model) {
        model = isStructure(u)
          ? new TurretModel(u.def, u.team)
          : isMinion(u)
            ? new MinionModel(u.def, u.team)
            : isWard(u)
              ? new WardModel(u.def, u.team, u.team === myTeam)
            : GLTF_CHAMPIONS[u.def.id]
              ? new GltfChampionModel(GLTF_CHAMPIONS[u.def.id], u.def, championLook(u.team))
              : new ChampionModel(u.def, championLook(u.team));
        model.arrive();
        this.models.set(u.id, model);
        this.scene.add(model.root);
        const bar = makeBar(u, u.id === this.playerId, u.team === myTeam);
        bar.root.zIndex = barOrder(u, u.id === this.playerId);
        this.unitBars.set(u.id, bar);
        this.bars.addChild(bar.root);
      }
      const p = renderPos(u);
      const alive = this.world.isAlive(u) && this.world.canSee(myTeam, u);
      model.hovered = this.aimer.hoverId === u.id;
      model.ult = gales.pose(u.id)?.k ?? null;
      model.root.rotation.x = model.root.rotation.z = 0;
      model.update(u, p, alive, dt);
      this.stepIn(u, model, p, alive, renderPos, dt);
      const lift = gales.lift(u.id) ?? (waiting.has(u.id) ? (this.lifts.get(u.id) ?? 0) : alive ? knockLift(u) + this.leapLift(u, p, renderPos) : 0);
      this.lifts.set(u.id, lift);
      model.root.position.y = lift;
      const height = unitHeight(u);
      if (gales.slump(u.id, SLUMP)) {
        // Turned about the middle of the body, not the feet.
        model.root.quaternion.premultiply(SLUMP);
        const mid = MIDDLE.set(0, height * 0.5, 0);
        model.root.position.add(mid).sub(mid.clone().applyQuaternion(SLUMP));
      }
      const drawing = alive && u.cast && isBarrage(u, u.cast.slot) ? { k: 1 - u.cast.remaining / Math.max(1e-6, u.cast.total), seconds: u.cast.total, dir: u.cast.dir } : null;
      this.vfx.ults.bow(u.id, p, height * 0.55, drawing, dt);
      this.vfx.ults.channel(u.id, p, lift, height, (alive && riteOf(u)?.elapsed) || null, dt);
      const state = alive ? fxState(u) : null;
      if (state && gales.lift(u.id) !== null) state.airborne = false; // it has its own wind
      if (alive && (u.def.id === 'crescentmaw' || u.def.id === 'emberwarden')) {
        this.vfx.brawl.unit(u.id, p, lift, height, u.def.radius, brawlState(u, model), dt);
      }
      this.vfx.unit(u.id, p, lift, height, u.def.radius, state, dt);
      const head = this.camera.worldToScreen(p, unitHeight(u) + BAR_LIFT + lift);
      const bar = this.unitBars.get(u.id)!;
      bar.byTouch = this.byTouch(u.id);
      bar.update(u, alive, head, this.camera.worldToScreen(p));
    }
    this.vfx.sweep();
  }

  /** How high a unit is on a Brazier Leap: up and over in an arc, higher for a longer one. */
  private leapLift(u: Unit, at: Vec, renderPos: RenderPos): number {
    const follow = u.dash?.follow;
    const goal = follow && u.def.abilities[follow.slot]?.kind === 'leapStrike' ? this.world.units.get(follow.targetId) : undefined;
    if (!goal) {
      this.leaps.delete(u.id);
      return 0;
    }
    const left = Math.max(0, dist(at, renderPos(goal)) - goal.def.radius);
    const whole = Math.max(this.leaps.get(u.id) ?? 1, left);
    this.leaps.set(u.id, whole);
    const k = 1 - left / whole;
    return Math.min(LEAP_LIFT, 40 + whole * 0.25) * 4 * k * (1 - k);
  }

  /** A spell or auto-attack landing, drawn in 3D; false when it is left to the flat spark. */
  private hitFx(ev: Extract<SimEvent, { type: 'damage' }>, attacker: Unit | undefined, chest: number): boolean {
    if (!attacker || !isChampion(attacker)) return false;
    if (ev.source === 'ignite') {
      this.vfx.sparks(ev.pos, chest, 4, 0xffe39a, 0xff7a2f, 160, { up: 140, size: 18, life: 0.4 });
      return true;
    }
    if (ev.detonation) {
      this.vfx.fluxBurst(ev.pos, chest, this.world.units.get(ev.targetId)?.def.radius ?? 60);
      return true;
    }
    if (ev.source === 'attack') {
      this.vfx.hit(ev.pos, chest, this.fxColor(attacker));
      return true;
    }
    const ability = attacker.def.abilities[ev.source];
    // Sonic Wave and Resonating Strike have their own, bigger moments.
    if (ability?.kind === 'sonicWave') return true;
    const radius = this.world.units.get(ev.targetId)?.def.radius ?? 60;
    const { brawl } = this.vfx;
    switch (ability?.kind) {
      case 'rend': {
        const flurry = attacker.statuses.find((st) => st.kind === 'rending');
        brawl.rend(ev.pos, chest, flurry?.kind === 'rending' && flurry.empowered);
        return true;
      }
      case 'cull':
        brawl.cut(ev.pos, chest, false);
        return true;
      case 'slice':
        brawl.cut(ev.pos, chest, !!attacker.dash?.slice?.empowered);
        return true;
      case 'dominus':
        brawl.scour(ev.pos, chest);
        return true;
      case 'leapStrike':
        brawl.leapHit(ev.pos, chest);
        return true;
      case 'empower':
        brawl.kindle(ev.pos, chest, false);
        return true;
      case 'counterStrike':
      case 'grandmaster':
        brawl.kindle(ev.pos, chest, ability.kind === 'grandmaster');
        return true;
    }
    if (ability && isBarrage(attacker, ev.source)) {
      const flight = this.world.projectiles.find((p) => p.kind === 'skillshot' && p.ownerId === attacker.id && p.slot === ev.source);
      const dir = flight?.kind === 'skillshot' ? flight.dir : normalize(sub(ev.pos, attacker.pos));
      this.vfx.ults.barrageHit(ev.pos, chest, dir);
    } else if (attacker.def.id === 'wayfinder' && ability?.kind === 'skillshot' && ev.source === 'Q') this.vfx.arcaneHit(ev.pos, chest);
    else if (ability?.kind === 'lastBreath') return true; // the slam says it
    else if (attacker.def.id === 'exiledblade') this.vfx.windHit(ev.pos, chest);
    else if (ability?.kind === 'skillshot' && ability.stun) this.vfx.shockHit(ev.pos, chest, radius);
    else if (ability?.kind === 'arcanopulse') this.vfx.arcZap(ev.pos, chest);
    else if (ability?.kind === 'eye' || ability?.kind === 'rite') this.vfx.arcZap(ev.pos, chest, 0.7);
    else this.vfx.impact(ev.pos, chest, this.fxColor(attacker), 1);
    return true;
  }

  private fxColor(u: Unit | undefined): number {
    if (!u) return COLORS.text;
    return FX_COLORS[u.def.id] ?? teamLight(u.team);
  }

  private drawShadows(shadowPos: ShadowPos, dt: number): void {
    const live = new Set(this.world.shadows.map((sh) => sh.id));
    for (const [id, model] of this.shadowModels) {
      if (live.has(id)) continue;
      model.root.removeFromParent();
      model.dispose();
      this.shadowModels.delete(id);
    }
    for (const sh of this.world.shadows) {
      const owner = this.world.units.get(sh.ownerId);
      if (!owner) continue;
      let model = this.shadowModels.get(sh.id);
      if (!model) {
        model = new ChampionModel(owner.def, shadowLook);
        this.shadowModels.set(sh.id, model);
        this.scene.add(model.root);
      }
      // Fade out over the last second.
      model.pose(shadowPos(sh), owner.facing, Math.min(1, sh.remaining) * (sh.swapped ? 0.55 : 0.8), dt);
    }
  }

  // --- missiles -------------------------------------------------------------

  private drawMissiles(renderPos: RenderPos, projectilePos: ProjectilePos, dt: number): void {
    const live = new Set(this.world.projectiles.map((p) => p.id));
    for (const [id, view] of this.missiles) {
      if (live.has(id)) continue;
      this.missiles.delete(id);
      const seen = this.missilesSeen.get(id);
      this.missilesSeen.delete(id);
      const ending = seen && this.endingOf(view, seen, renderPos);
      if (ending) this.endings.push(ending);
      else view.dispose();
    }
    this.endings = this.endings.filter((e) => {
      e.travelled = Math.min(e.length, e.travelled + e.speed * dt);
      const k = e.length > 0 ? e.travelled / e.length : 1;
      const at = lerpVec(e.from, e.to, k);
      const h = e.h0 + (e.h1 - e.h0) * k;
      e.view.update(at.x, at.y, h, e.heading, dt);
      this.vfx.trail(e.view.look, at, h, e.heading, dt, COLORS.text);
      if (k < 1) return true;
      e.view.dispose();
      const fizzle = FIZZLE_COLORS[e.view.look];
      if (!e.hit && fizzle !== undefined) this.vfx.fizzle(at, h, fizzle);
      return false;
    });
    for (const p of this.world.projectiles) {
      const owner = this.world.units.get(p.ownerId);
      let view = this.missiles.get(p.id);
      if (!view) {
        view = new MissileView(missileLook(p), p, { main: teamColor(p.team), light: teamLight(p.team) });
        this.missiles.set(p.id, view);
        this.scene.add(view.root);
        if (view.look === 'tornado') this.vfx.gust(owner ? renderPos(owner) : p.pos, owner ? unitHeight(owner) : 170);
      }
      const at = projectilePos(p);
      let height = MISSILE_HEIGHT;
      let heading = 0;
      if (p.kind === 'skillshot') {
        heading = angleOf(p.dir);
        if (view.look === 'orb') height = ORB_HEIGHT;
        else if (view.look === 'barrage') height = BARRAGE_HEIGHT;
      } else {
        const target = this.world.units.get(p.targetId);
        const goal = target ? renderPos(target) : at;
        heading = angleOf(sub(goal, at));
        const chest = target ? unitHeight(target) * 0.55 : ATTACK_HEIGHT;
        height = chest;
        // Turret shots drop from the crystal onto their target.
        if (owner && isStructure(owner)) {
          const crystal = (this.models.get(owner.id) as TurretModel | undefined)?.crystalHeight ?? 380;
          const k = Math.min(1, dist(at, goal) / Math.max(1, owner.def.attackRange + owner.def.radius));
          height = chest + (crystal - chest) * k;
        } else if (!target) {
          height = ATTACK_HEIGHT;
        }
      }
      view.update(at.x, at.y, height, heading, dt);
      this.vfx.trail(view.look, at, height, heading, dt, teamLight(p.team));
      this.missilesSeen.set(p.id, { p, at, height, heading });
    }
  }

  /**
   * Where a missile the sim just finished really went: into the target's body for a homing
   * shot; for a skillshot, into the first body along its path if it stops on hits, else on to
   * the end of its range or the wind wall that broke it. Null when there is nothing to show.
   */
  private endingOf(view: MissileView, seen: MissileSeen, renderPos: RenderPos): MissileEnding | null {
    const { p, at } = seen;
    // Cover what's left quickly: the hit has already been called.
    const finish = (to: Vec, h1: number, hit: boolean): MissileEnding | null => {
      const length = dist(at, to);
      if (length < 2) return null;
      return { view, from: at, to, h0: seen.height, h1, heading: seen.heading, speed: Math.max(p.speed, length / 0.07), length, travelled: 0, hit };
    };
    if (p.kind === 'homing') {
      const target = this.world.units.get(p.targetId);
      if (!target) return null;
      return finish(renderPos(target), unitHeight(target) * 0.55, true);
    }
    const dir = p.dir;
    // Flew on into the dark: nothing more to see of it.
    if (p.team !== this.myTeam && !seesPoint(this.world, this.myTeam, add(p.pos, scale(dir, p.speed * 0.07)))) return null;
    const left = Math.max(0, p.range - p.travelled) + dist(at, p.pos);
    if (p.stopsAtFirstHit) {
      const ability = UNIT_DEFS[p.champ]?.abilities[p.slot];
      const championsOnly = ability?.kind === 'skillshot' && !!ability.championsOnly;
      const reach = Math.min(left, dist(at, p.pos) + p.speed * 0.1 + 60);
      const ahead = add(at, scale(dir, reach));
      let best: { u: Unit; along: number } | null = null;
      for (const u of this.world.units.values()) {
        if (u.team === p.team || ignoresAbilities(u) || !this.world.isAlive(u) || (championsOnly && !isChampion(u))) continue;
        const c = renderPos(u);
        if ((c.x - at.x) * dir.x + (c.y - at.y) * dir.y > left) continue; // past its range, as in the sim
        const hitAt = segmentCircleHit(at, ahead, c, u.def.radius + p.width / 2 + 12);
        if (hitAt === null) continue;
        // Into the body: on to the point of the path nearest its center.
        const along = Math.max(hitAt * reach, (c.x - at.x) * dir.x + (c.y - at.y) * dir.y);
        if (!best || along < best.along) best = { u, along };
      }
      if (best) return finish(add(at, scale(dir, best.along)), unitHeight(best.u) * 0.55, true);
    }
    let length = left;
    for (const w of this.world.walls) {
      if (w.team === p.team) continue;
      const t = wallCrossing(at, add(at, scale(dir, length)), w);
      if (t !== null) length *= t;
    }
    return finish(add(at, scale(dir, length)), seen.height, false);
  }

  // --- turret beams and hit sparks (screen space, above everything) ---------

  private drawAir(renderPos: RenderPos, dt: number): void {
    const g = this.air.clear();
    const z = this.camera.pixelsPerUnit;

    // Turret aggro: a beam from the crystal to whatever it is shooting, red when it's you.
    for (const t of this.world.units.values()) {
      if (!isStructure(t) || t.order.kind !== 'attack' || !this.world.isAlive(t)) continue;
      const target = this.world.units.get(t.order.targetId);
      if (!target || !this.world.isAlive(target)) continue;
      const crystal = (this.models.get(t.id) as TurretModel | undefined)?.crystalHeight ?? 380;
      const from = this.camera.worldToScreen(t.pos, crystal);
      const to = this.camera.worldToScreen(renderPos(target), unitHeight(target) * 0.55);
      const onMe = target.id === this.playerId;
      g.moveTo(from.x, from.y)
        .lineTo(to.x, to.y)
        .stroke({ width: (onMe ? 4 : 2) * z, color: onMe ? COLORS.red : teamLight(t.team), alpha: onMe ? 0.85 : 0.35 });
    }

    this.sparks = this.sparks.filter((sp) => (sp.age += dt) < SPARK_SECONDS);
    for (const sp of this.sparks) {
      const t = sp.age / SPARK_SECONDS;
      const s = this.camera.worldToScreen(sp.pos, ATTACK_HEIGHT);
      g.circle(s.x, s.y, (12 + 34 * t) * z).stroke({ width: 4 * (1 - t) + 1, color: sp.color, alpha: 1 - t });
    }
  }

  // --- floating combat text -------------------------------------------------

  private float(text: string, pos: Vec, color: number, size: number): void {
    const t = new Text({
      text,
      style: { fontFamily: FONT, fontSize: size, fontWeight: 'bold', fill: color, stroke: { color: 0x000000, width: 4 } },
    });
    t.anchor.set(0.5);
    this.texts.addChild(t);
    this.floats.push({ text: t, pos: { ...pos }, drift: (Math.random() - 0.5) * 40, age: 0 });
  }

  private drawFloats(dt: number): void {
    this.floats = this.floats.filter((f) => {
      f.age += dt;
      const t = f.age / FLOAT_SECONDS;
      if (t >= 1) {
        f.text.destroy();
        return false;
      }
      const s = this.camera.worldToScreen(f.pos, FLOAT_HEIGHT);
      f.text.position.set(s.x + f.drift * t, s.y - 50 * t);
      f.text.alpha = 1 - t * t;
      f.text.scale.set(t < 0.1 ? 1 + (0.1 - t) * 4 : 1);
      return true;
    });
  }
}

/** Whether this slot is the Wayfinder's Skyline Barrage, whose bow and missile have effects of their own. */
function isBarrage(u: Unit, slot: string): boolean {
  return u.def.id === 'wayfinder' && slot === 'R';
}

/** Knocked up: up and back down in an arc over the airborne time. */
function knockLift(u: Unit): number {
  const air = u.statuses.find((st) => st.kind === 'airborne');
  return air?.kind === 'airborne' ? AIRBORNE_LIFT * Math.sin(Math.PI * Math.min(1, 1 - air.remaining / air.total)) : 0;
}

/** What the bruisers' effects need to know about one of them. */
function brawlState(u: Unit, model: UnitModel): BrawlState {
  const readied = readiedOf(u);
  const kind = readied && u.def.abilities[readied.slot]?.kind;
  const slice = u.dash?.slice;
  const follow = u.dash?.follow;
  return {
    weapon: model instanceof GltfChampionModel ? model.weaponPos() : null,
    readied: kind === 'rend' || kind === 'empower' ? kind : null,
    enraged: hasFury(u),
    dominus: !!dominusOf(u),
    burning: (grandmasterOf(u)?.armor ?? 0) > 0,
    evasion: evasionOf(u)?.remaining ?? 0,
    mastery: masteryReady(u),
    rush: slice && u.dash ? { dir: normalize(sub(u.dash.to, u.dash.from)), empowered: slice.empowered } : null,
    leaping: !!follow && u.def.abilities[follow.slot]?.kind === 'leapStrike',
  };
}

/** What lasting effects a unit is showing. */
function fxState(u: Unit): UnitFxState {
  let slowed = false, burning = false, exhausted = false, sonicMarked = false, flux = 0;
  for (const st of u.statuses) {
    if (st.kind === 'mark') flux = Math.max(flux, st.remaining);
    else if (st.kind === 'slow') slowed = true;
    else if (st.kind === 'burn') burning = true;
    else if (st.kind === 'exhausted') exhausted = true;
    else if (st.kind === 'sonicMark') sonicMarked = true;
  }
  const tempest = Object.values(u.def.abilities).find((a) => a?.kind === 'steelTempest');
  const storm = u.statuses.find((st) => st.kind === 'gatheringStorm');
  const stormReady = tempest?.kind === 'steelTempest' && storm?.kind === 'gatheringStorm' && storm.stacks >= tempest.stacksForTornado ? storm.remaining : 0;
  const charging = chargingOf(u);
  const pulse = charging && u.def.abilities[charging.slot];
  const charge = pulse?.kind === 'arcanopulse' ? Math.max(0.05, Math.min(1, charging!.elapsed / pulse.chargeTime)) : 0;
  const released = u.cast && u.def.abilities[u.cast.slot]?.kind === 'arcanopulse' ? 1 - u.cast.remaining / Math.max(1e-6, u.cast.total) : 0;
  return { stunned: isStunned(u), slowed, burning, exhausted, sonicMarked, flux, stormReady, airborne: isAirborne(u), charge, release: u.cast && released >= 0 && u.def.abilities[u.cast.slot]?.kind === 'arcanopulse' ? Math.max(0.02, released) : 0, facing: u.facing };
}

/** Which 3D figure a missile gets. */
function missileLook(p: Projectile): MissileLook {
  if (p.kind === 'homing') {
    const kind = UNIT_DEFS[p.champ]?.kind;
    if (kind === 'turret' || kind === 'minion') return kind;
    return p.source === 'attack' ? 'attack' : 'bolt';
  }
  if (p.knockup) return 'tornado';
  if (p.sonicMark) return 'sonic';
  if (p.stun) return 'shock';
  if (p.slot === 'W' && p.champ === 'wayfinder') return 'orb';
  if (p.slot === 'Q' && p.champ === 'wayfinder') return 'arcane';
  if (p.slot === 'R' && p.champ === 'wayfinder') return 'barrage';
  if (p.champ === 'shadeblade' || p.fromShadow) return 'shuriken';
  return 'skillshot';
}

/** A filled lane on the floor with an arrowhead, used for skillshot aim. */
function drawLane(g: GroundPainter, origin: Vec, dir: Vec, length: number, width: number, color: number, fill: number, edge: number): void {
  const hw = width / 2;
  const perp = { x: -dir.y, y: dir.x };
  const at = (along: number, side: number) => add(origin, add(scale(dir, along), scale(perp, side)));
  const lane = [at(0, hw), at(length, hw), at(length, -hw), at(0, -hw)];
  g.convex(lane, color, fill);
  g.outline(lane, 5, color, edge);
  // The arrowhead points the way from inside the lane, so the outline is only what hits.
  const head = Math.min(hw * 0.9, length / 2);
  g.line(at(length - head, hw * 0.7), at(length - 8, 0), 5, color, edge).line(at(length - head, -hw * 0.7), at(length - 8, 0), 5, color, edge);
}

/** How far along a-b (0..1) it crosses a wind wall, or null. */
function wallCrossing(a: Vec, b: Vec, w: WindWall): number | null {
  const half = w.width / 2;
  const p = { x: w.pos.x - w.dir.y * half, y: w.pos.y + w.dir.x * half };
  const q = { x: w.pos.x + w.dir.y * half, y: w.pos.y - w.dir.x * half };
  const r = sub(b, a);
  const sv = sub(q, p);
  const den = r.x * sv.y - r.y * sv.x;
  if (Math.abs(den) < 1e-9) return null;
  const ap = sub(p, a);
  const t = (ap.x * sv.y - ap.y * sv.x) / den;
  const u = (ap.x * r.y - ap.y * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
