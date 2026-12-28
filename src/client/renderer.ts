import { t } from './i18n';
import { Container, Graphics, Text } from 'pixi.js';
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PlaneGeometry,
  Scene,
  type WebGLRenderer,
} from 'three';
import { MISSILE_HEIGHT, atRank } from '../sim/defs';
import { add, angleOf, dist, normalize, scale, sub, type Vec } from '../sim/math';
import {
  chargedRange,
  chargingOf,
  isAirborne,
  isChampion,
  isStunned,
  recastOf,
  riteOf,
  isMinion,
  isStructure,
  shieldOf,
  stormStacks,
  type GameView,
  type Projectile,
  type Shadow,
  type SimEvent,
  type Unit,
  type WindWall,
  type Zone,
} from '../sim/world';
import type { Camera } from './camera';
import type { Controls, MarkerKind } from './controls';
import { barOrder, makeBar, type UnitBar } from './overlay';
import { buildMap, type MapScene } from './three/map';
import { ARCANE_COLOR, MARK_COLOR, ULT_COLOR, MissileView, type MissileLook } from './three/missiles';
import { ChampionModel, MinionModel, TurretModel, championLook, shadowLook, type UnitModel } from './three/models';
import { GLTF_CHAMPIONS, GltfChampionModel, loadChampionModel } from './three/gltfChampion';
import { GroundPainter } from './three/painter';
import { COLORS, FONT, SUMMONER_COLORS, modelHeight, teamColor, teamLight } from './theme';

/** Combat text starts this high above a unit's feet. */
const FLOAT_HEIGHT = 220;
/** Space above a model's top before its health bar, in world units. */
const BAR_LIFT = 20;
const MARKER_SECONDS = 0.45;
const SPARK_SECONDS = 0.3;
const FLOAT_SECONDS = 0.9;
const BLINK_TRAIL_SECONDS = 0.35;
const SHADOW_COLOR = 0x2a1740;
const DEATH_MARK_COLOR = 0xff2e4d;
const SLOW_COLOR = 0x7fd3ff;
const SLASH_SECONDS = 0.3;
const THRUST_SECONDS = 0.25;
const WIND_COLOR = 0xcfe8ff;
const WALL_HEIGHT = 260;
/** How high a knocked-up unit rises at the top of its arc, in world units. */
const AIRBORNE_LIFT = 120;
/** Enemy turret range shows up when you come this close to it. */
const TURRET_RING_NOTICE = 450;
/** Auto-attacks and bolts fly at about chest height. */
const ATTACK_HEIGHT = 90;
const BACKGROUND = 0x0d1a12;
const BEAM_SECONDS = 0.45;
const STUN_COLOR = 0xffe066;
/** The monk's golden ki: Echo Strike's mark and Thunder Stomp. */
const KI_COLOR = 0xffb347;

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

interface Thrust {
  pos: Vec;
  dir: Vec;
  range: number;
  width: number;
  age: number;
}

interface Beam {
  unitId: number;
  pos: Vec;
  dir: Vec;
  range: number;
  width: number;
  age: number;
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
  private readonly painter = new GroundPainter();
  private readonly models = new Map<number, UnitModel>();
  private readonly shadowModels = new Map<number, ChampionModel>();
  private readonly missiles = new Map<number, MissileView>();
  private readonly wallMeshes = new Map<number, Mesh>();
  private thrusts: Thrust[] = [];
  private beams: Beam[] = [];
  /** Screen-space overlay layers. */
  private readonly bars = new Container();
  private readonly air = new Graphics();
  private readonly texts = new Container();
  private readonly unitBars = new Map<number, UnitBar>();
  private markers: ClickMarker[] = [];
  private sparks: Spark[] = [];
  private blinks: BlinkTrail[] = [];
  private slashes: SlashRing[] = [];
  private floats: FloatingText[] = [];

  constructor(
    private readonly gl: WebGLRenderer,
    overlay: Container,
    private readonly world: GameView,
    private readonly camera: Camera,
    private readonly controls: Controls,
    private readonly playerId: number,
  ) {
    // Start fetching the models before anyone spawns.
    for (const spec of Object.values(GLTF_CHAMPIONS)) void loadChampionModel(spec).catch(() => {});
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = PCFShadowMap;
    gl.toneMapping = ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.05;
    this.scene.background = new Color(BACKGROUND);
    this.scene.fog = new Fog(BACKGROUND, 4500, 9000);

    this.scene.add(new HemisphereLight(0xcfe3ff, 0x2a3a2a, 1.4));
    // The sun hangs high toward the top of the screen and casts soft shadows down it. Its
    // shadow box follows the camera, so it only needs to cover what's on screen.
    const sun = this.sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const box = 2200;
    Object.assign(sun.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 100, far: 6000 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 2;
    this.scene.add(sun, sun.target);

    this.map = buildMap(gl.capabilities.getMaxAnisotropy());
    this.scene.add(this.map.root, this.painter.mesh);
    this.bars.sortableChildren = true;
    overlay.addChild(this.bars, this.air, this.texts);
  }

  addMarker(pos: Vec, kind: MarkerKind): void {
    this.markers.push({ pos: { ...pos }, color: kind === 'move' ? COLORS.moveMarker : COLORS.attackMarker, age: 0 });
  }

  handleEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'damage': {
        const model = this.models.get(ev.targetId);
        if (model) {
          model.flash = 1;
          model.pop = 1;
        }
        // Like LoL, only show numbers for damage you deal or take; the minion war stays quiet.
        if (ev.sourceId !== this.playerId && ev.targetId !== this.playerId) {
          this.sparks.push({ pos: { ...ev.pos }, color: COLORS.muted, age: SPARK_SECONDS * 0.4 });
          break;
        }
        const color = ev.detonation
          ? MARK_COLOR
          : ev.source !== 'attack'
            ? 0x8fd0ff
            : ev.targetId === this.playerId
              ? 0xff6b6b
              : COLORS.text;
        this.sparks.push({ pos: { ...ev.pos }, color, age: 0 });
        this.float(String(Math.round(ev.amount)), ev.pos, color, ev.detonation ? 32 : ev.source !== 'attack' ? 28 : 24);
        break;
      }
      case 'marked': {
        const u = this.world.units.get(ev.unitId);
        if (u) this.float(t().floats.marked, u.pos, MARK_COLOR, 16);
        break;
      }
      case 'blink': {
        const u = this.world.units.get(ev.unitId);
        const color = u ? teamLight(u.team) : COLORS.text;
        this.blinks.push({ from: ev.from, to: ev.to, color, age: 0 });
        this.sparks.push({ pos: ev.from, color, age: 0 }, { pos: ev.to, color, age: 0 });
        break;
      }
      case 'summoner': {
        const u = this.world.units.get(ev.unitId);
        const target = ev.targetId === null ? undefined : this.world.units.get(ev.targetId);
        const color = SUMMONER_COLORS[ev.spell];
        if (u && target) {
          // Ignite and Exhaust: a quick line from caster to target.
          this.blinks.push({ from: { ...u.pos }, to: { ...target.pos }, color, age: 0 });
          this.float(ev.spell === 'ignite' ? t().floats.ignite : t().floats.exhaust, target.pos, color, 18);
        } else if (u && ev.spell === 'heal') {
          this.float(`+${Math.round(ev.amount)}`, u.pos, color, 24);
          this.sparks.push({ pos: { ...u.pos }, color, age: 0 });
        } else if (u && ev.spell === 'barrier') {
          this.sparks.push({ pos: { ...u.pos }, color, age: 0 });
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
        break;
      }
      case 'beam':
        this.beams.push({ unitId: ev.unitId, pos: ev.pos, dir: ev.dir, range: ev.range, width: ev.width, age: 0 });
        break;
      case 'zoneBurst':
        this.slashes.push({ pos: ev.pos, radius: ev.radius, color: ev.kind === 'rite' ? ARCANE_COLOR : 0x9fe2ff, age: 0 });
        this.sparks.push({ pos: ev.pos, color: ARCANE_COLOR, age: 0 });
        break;
      case 'stunned': {
        const u = this.world.units.get(ev.unitId);
        if (u && isChampion(u)) this.float(t().floats.stunned, u.pos, STUN_COLOR, 22);
        break;
      }
      case 'manaSurge': {
        const u = this.world.units.get(ev.unitId);
        if (u && ev.unitId === this.playerId) this.float(`+${Math.round(ev.amount)}`, u.pos, ARCANE_COLOR, 18);
        break;
      }
      case 'thrust':
        this.thrusts.push({ pos: ev.pos, dir: ev.dir, range: ev.range, width: ev.width, age: 0 });
        break;
      case 'knockup': {
        const u = this.world.units.get(ev.unitId);
        if (u && isChampion(u)) this.float(t().floats.airborne, u.pos, WIND_COLOR, 22);
        break;
      }
      case 'blocked':
        this.sparks.push({ pos: ev.pos, color: WIND_COLOR, age: 0 });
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
        this.blinks.push({ from: ev.from, to: ev.to, color: WIND_COLOR, age: 0 });
        this.sparks.push({ pos: ev.to, color: ULT_COLOR, age: 0 });
        this.slashes.push({ pos: ev.to, radius: 160, color: ULT_COLOR, age: 0 });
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
        break;
      }
      case 'attackCanceled':
        if (ev.unitId === this.playerId) {
          const u = this.world.units.get(ev.unitId);
          if (u) this.float(t().floats.cancel, u.pos, COLORS.muted, 16);
        }
        break;
      case 'skillshotExpired':
        this.sparks.push({ pos: ev.pos, color: COLORS.muted, age: 0 });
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
    this.map.update(dt);

    this.drawGroundFx(renderPos, projectilePos, shadowPos, dt);
    this.drawUnits(renderPos, dt);
    this.drawShadows(shadowPos, dt);
    this.drawWalls();
    this.drawMissiles(renderPos, projectilePos, dt);
    this.drawAir(renderPos, dt);
    this.drawFloats(dt);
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
      const hovered = this.controls.hoverId === u.id;
      // Selection ring under champions, and under whatever enemy the cursor is on.
      if (isChampion(u) || hovered) g.ring(p, u.def.radius + 6, hovered ? 8 : 5, teamColor(u.team), 0.9);
      if (u.statuses.some((st) => st.kind === 'mark')) g.ring(p, u.def.radius + 16 + pulse * 4, 6, MARK_COLOR, 0.6 + 0.4 * pulse);
      const deathMark = u.statuses.find((st) => st.kind === 'deathMark');
      if (deathMark) {
        // Tightens as the detonation approaches.
        g.ring(p, u.def.radius + 10 + deathMark.remaining * 18, 7, DEATH_MARK_COLOR, 0.6 + 0.4 * pulse);
      }
      if (u.statuses.some((st) => st.kind === 'burn')) g.ring(p, u.def.radius + 8 + pulse * 3, 6, SUMMONER_COLORS.ignite, 0.5 + 0.4 * pulse);
      if (u.statuses.some((st) => st.kind === 'exhausted')) g.ring(p, u.def.radius + 12, 7, SUMMONER_COLORS.exhaust, 0.75);
      if (shieldOf(u) > 0) g.disc(p, u.def.radius + 4, SUMMONER_COLORS.barrier, 0.15).ring(p, u.def.radius + 4, 6, SUMMONER_COLORS.barrier, 0.85);
      if (u.statuses.some((st) => st.kind === 'slow')) g.disc(p, u.def.radius + 2, SLOW_COLOR, 0.18);
      if (isAirborne(u)) g.ring(p, u.def.radius + 10 + pulse * 4, 6, WIND_COLOR, 0.8);
      if (u.statuses.some((st) => st.kind === 'sonicMark')) g.ring(p, u.def.radius + 14 + pulse * 4, 7, KI_COLOR, 0.7 + 0.3 * pulse);
      if (u.statuses.some((st) => st.kind === 'tempestMark')) g.ring(p, u.def.radius + 8, 5, KI_COLOR, 0.45);
      if (u.statuses.some((st) => st.kind === 'omnivamp')) g.ring(p, u.def.radius + 10 + pulse * 3, 6, 0xff5a5a, 0.7);
      if (isStunned(u)) g.ring(p, u.def.radius + 12 + pulse * 3, 7, STUN_COLOR, 0.85);
      // Gathering power: a charging beam or an artillery channel glows at the caster's feet.
      if (chargingOf(u)) g.disc(p, u.def.radius + 20, ARCANE_COLOR, 0.12 + 0.1 * pulse).ring(p, u.def.radius + 20, 5, ARCANE_COLOR, 0.8);
      if (riteOf(u)) g.disc(p, u.def.radius + 60, ARCANE_COLOR, 0.15).ring(p, u.def.radius + 60 + pulse * 6, 8, ARCANE_COLOR, 0.9);
    }

    // Your Echo Strike recast: a tether to the mark it would dash to.
    if (player && playerAlive) {
      const mark = recastOf(player, 'Q');
      const marked = mark?.targetId != null ? this.world.units.get(mark.targetId) : undefined;
      if (marked && this.world.isAlive(marked)) g.line(renderPos(player), renderPos(marked), 5, KI_COLOR, 0.35 + 0.25 * pulse, true);
    }

    // Blasts on their way down: both teams see where they will land, filling up until they do.
    for (const z of this.world.zones) this.drawZone(g, z);

    // Each skillshot's shadow on the floor, as wide as it hits: where it really is, under the
    // glowing missile. Dodge the shadow, not the glow.
    for (const p of this.world.projectiles) {
      if (p.kind !== 'skillshot') continue;
      g.disc(projectilePos(p), p.width / 2, 0x000000, 0.22);
    }

    if (player && playerAlive) {
      const pp = renderPos(player);
      if (this.controls.attackMoveArmed) g.ring(pp, player.def.attackRange + player.def.radius, 5, 0xffffff, 0.45);
      const slot = this.controls.aiming;
      const myShadows = this.world.shadows.filter((sh) => sh.ownerId === player.id);
      const mimicking = slot && player.def.shadowMimics?.includes(slot) ? myShadows : [];
      const aimed = slot && player.def.abilities[slot];
      const mouse = this.controls.mouseWorld;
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
        g.disc(at, riteAbility.radius, ARCANE_COLOR, ready ? 0.18 : 0.06).ring(at, riteAbility.radius, 6, ARCANE_COLOR, ready ? 0.95 : 0.4);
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
        const ally = [...this.world.units.values()]
          .filter((u) => u.team === player.team && u.id !== player.id && !isStructure(u) && this.world.isAlive(u) && dist(pp, u.pos) <= aimed.range + u.def.radius)
          .sort((a, b) => dist(mouse, a.pos) - dist(mouse, b.pos))[0];
        if (ally && dist(mouse, ally.pos) <= 250 + ally.def.radius) {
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
          g.disc(sp, aimed.radius, MARK_COLOR, 0.1).ring(sp, aimed.radius, 5, MARK_COLOR, 0.6);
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
          .filter((u) => u.team !== player.team && this.world.isAlive(u) && dist(pp, u.pos) <= aimed.range + u.def.radius)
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
              dist(pp, u.pos) <= aimed.range + u.def.radius &&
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
      } else if (aimed?.kind === 'blink') {
        const dest = add(pp, scale(dir, Math.min(aimed.range, dist(pp, mouse))));
        g.ring(pp, aimed.range, 5, color, 0.6);
        g.disc(dest, player.def.radius, color, 0.25).ring(dest, player.def.radius, 5, color, 0.9);
        if (aimed.bolt) g.ring(dest, aimed.bolt.range, 3, color, 0.2);
      }
    }

    this.beams = this.beams.filter((b) => (b.age += dt) < BEAM_SECONDS);
    for (const b of this.beams) {
      const k = b.age / BEAM_SECONDS;
      drawLane(g, b.pos, b.dir, b.range, b.width * (1 + 0.3 * k), ARCANE_COLOR, 0.5 * (1 - k), 0.95 * (1 - k));
    }

    this.thrusts = this.thrusts.filter((t) => (t.age += dt) < THRUST_SECONDS);
    for (const t of this.thrusts) {
      const k = t.age / THRUST_SECONDS;
      drawLane(g, t.pos, t.dir, t.range * (0.7 + 0.3 * k), t.width * (1 - 0.5 * k), WIND_COLOR, 0.45 * (1 - k), 0.9 * (1 - k));
    }

    this.slashes = this.slashes.filter((r) => (r.age += dt) < SLASH_SECONDS);
    for (const r of this.slashes) {
      const t = r.age / SLASH_SECONDS;
      g.ring(r.pos, r.radius * (0.6 + 0.4 * t), 14 * (1 - t) + 3, r.color, 0.8 * (1 - t));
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
    const color = z.kind === 'rite' ? ARCANE_COLOR : 0x9fe2ff;
    g.disc(z.pos, z.radius * k, color, 0.25).ring(z.pos, z.radius, 6, color, 0.9);
    if (z.centerRadius > 0) g.ring(z.pos, z.centerRadius, 4, color, 0.6);
  }

  private drawUnits(renderPos: RenderPos, dt: number): void {
    for (const [id, model] of this.models) {
      if (this.world.units.has(id)) continue;
      model.root.removeFromParent();
      model.dispose();
      this.models.delete(id);
      this.unitBars.get(id)?.root.destroy({ children: true });
      this.unitBars.delete(id);
    }
    const myTeam = this.world.units.get(this.playerId)?.team ?? 'blue';
    for (const u of this.world.units.values()) {
      let model = this.models.get(u.id);
      if (!model) {
        model = isStructure(u)
          ? new TurretModel(u.def, u.team)
          : isMinion(u)
            ? new MinionModel(u.def, u.team)
            : GLTF_CHAMPIONS[u.def.id]
              ? new GltfChampionModel(GLTF_CHAMPIONS[u.def.id], u.def, championLook(u.team))
              : new ChampionModel(u.def, championLook(u.team));
        this.models.set(u.id, model);
        this.scene.add(model.root);
        const bar = makeBar(u, u.id === this.playerId, u.team === myTeam);
        bar.root.zIndex = barOrder(u, u.id === this.playerId);
        this.unitBars.set(u.id, bar);
        this.bars.addChild(bar.root);
      }
      const p = renderPos(u);
      const alive = this.world.isAlive(u);
      model.hovered = this.controls.hoverId === u.id;
      model.update(u, p, alive, dt);
      // Knocked up: up and back down in an arc over the airborne time.
      const air = u.statuses.find((st) => st.kind === 'airborne');
      const lift = air?.kind === 'airborne' && alive ? AIRBORNE_LIFT * Math.sin(Math.PI * Math.min(1, 1 - air.remaining / air.total)) : 0;
      model.root.position.y = lift;
      const head = this.camera.worldToScreen(p, modelHeight(u.def) + BAR_LIFT + lift);
      this.unitBars.get(u.id)!.update(u, alive, head, this.camera.worldToScreen(p));
    }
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

  // --- wind walls ------------------------------------------------------------

  /** Each wind wall as a pale standing sheet across its width, fading out at the end. */
  private drawWalls(): void {
    const live = new Set(this.world.walls.map((w) => w.id));
    for (const [id, mesh] of this.wallMeshes) {
      if (live.has(id)) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      this.wallMeshes.delete(id);
    }
    for (const w of this.world.walls) {
      let mesh = this.wallMeshes.get(w.id);
      if (!mesh) {
        mesh = makeWall(w);
        this.wallMeshes.set(w.id, mesh);
        this.scene.add(mesh);
      }
      const fade = Math.min(1, w.remaining / 0.4, (w.total - w.remaining) / 0.15 + 0.2);
      (mesh.material as MeshBasicMaterial).opacity = 0.42 * fade;
    }
  }

  // --- missiles -------------------------------------------------------------

  private drawMissiles(renderPos: RenderPos, projectilePos: ProjectilePos, dt: number): void {
    const live = new Set(this.world.projectiles.map((p) => p.id));
    for (const [id, view] of this.missiles) {
      if (live.has(id)) continue;
      view.dispose();
      this.missiles.delete(id);
    }
    for (const p of this.world.projectiles) {
      const owner = this.world.units.get(p.ownerId);
      let view = this.missiles.get(p.id);
      if (!view) {
        view = new MissileView(missileLook(p, owner), p, { main: teamColor(p.team), light: teamLight(p.team) });
        this.missiles.set(p.id, view);
        this.scene.add(view.root);
      }
      const at = projectilePos(p);
      let height = MISSILE_HEIGHT;
      let heading = 0;
      if (p.kind === 'skillshot') {
        heading = angleOf(p.dir);
      } else {
        const target = this.world.units.get(p.targetId);
        const goal = target ? renderPos(target) : at;
        heading = angleOf(sub(goal, at));
        const chest = target ? modelHeight(target.def) * 0.55 : ATTACK_HEIGHT;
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
    }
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
      const to = this.camera.worldToScreen(renderPos(target), modelHeight(target.def) * 0.55);
      const onMe = target.id === this.playerId;
      g.moveTo(from.x, from.y)
        .lineTo(to.x, to.y)
        .stroke({ width: (onMe ? 4 : 2) * z, color: onMe ? COLORS.red : teamLight(t.team), alpha: onMe ? 0.85 : 0.35 });
    }

    // Charged beams: a bright line from the caster's hands to the end of the lane.
    for (const b of this.beams) {
      const k = b.age / BEAM_SECONDS;
      const from = this.camera.worldToScreen(b.pos, ATTACK_HEIGHT + 30);
      const to = this.camera.worldToScreen(add(b.pos, scale(b.dir, b.range)), ATTACK_HEIGHT);
      g.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({ width: b.width * 0.5 * z * (1 - k), color: ARCANE_COLOR, alpha: 0.55 * (1 - k) });
      g.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({ width: b.width * 0.15 * z * (1 - k) + 1, color: 0xffffff, alpha: 1 - k });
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

/** Which 3D figure a missile gets. */
function missileLook(p: Projectile, owner: Unit | undefined): MissileLook {
  if (p.kind === 'homing') {
    if (owner && isStructure(owner)) return 'turret';
    if (owner && isMinion(owner)) return 'minion';
    return p.source === 'attack' ? 'attack' : 'bolt';
  }
  if (p.knockup) return 'tornado';
  if (p.stun) return 'shock';
  if (p.slot === 'W' && owner?.def.id === 'wayfinder') return 'orb';
  if (p.slot === 'R') return 'barrage';
  if (owner?.def.id === 'shadeblade' || p.fromShadow) return 'shuriken';
  return 'skillshot';
}

/** A filled lane on the floor with an arrowhead, used for skillshot aim. */
function drawLane(g: GroundPainter, origin: Vec, dir: Vec, length: number, width: number, color: number, fill: number, edge: number): void {
  const hw = width / 2;
  const perp = { x: -dir.y, y: dir.x };
  const headLen = hw * 1.6;
  const bodyEnd = add(origin, scale(dir, length - headLen));
  const tip = add(origin, scale(dir, length));
  const corner = (base: Vec, side: number, w: number) => add(base, scale(perp, side * w));
  g.convex([corner(origin, 1, hw), corner(bodyEnd, 1, hw), corner(bodyEnd, -1, hw), corner(origin, -1, hw)], color, fill);
  g.convex([corner(bodyEnd, 1, hw * 1.7), tip, corner(bodyEnd, -1, hw * 1.7)], color, fill);
  g.outline(
    [corner(origin, 1, hw), corner(bodyEnd, 1, hw), corner(bodyEnd, 1, hw * 1.7), tip, corner(bodyEnd, -1, hw * 1.7), corner(bodyEnd, -1, hw), corner(origin, -1, hw)],
    5,
    color,
    edge,
  );
}

/** A wind wall's sheet: a vertical plane across the wall, bowed slightly toward the enemy. */
function makeWall(w: WindWall): Mesh {
  const geometry = new PlaneGeometry(w.width, WALL_HEIGHT, 12, 1);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / (w.width / 2);
    pos.setZ(i, (1 - x * x) * 40); // bow forward (away from the caster) in the middle
  }
  geometry.computeVertexNormals();
  const material = new MeshBasicMaterial({ color: WIND_COLOR, transparent: true, opacity: 0.4, side: DoubleSide, depthWrite: false });
  const mesh = new Mesh(geometry, material);
  // The plane's normal (+Z) should point along the wall's facing; sim (x, y) is three (x, z).
  mesh.position.set(w.pos.x, WALL_HEIGHT / 2, w.pos.y);
  mesh.rotation.y = Math.atan2(w.dir.x, w.dir.y);
  mesh.renderOrder = 2;
  return mesh;
}
