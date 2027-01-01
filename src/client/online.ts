import { t } from './i18n';
import { Client, type Room } from '@colyseus/sdk';
import { PLAYABLE, type StartLevel, type SummonerId, type SummonerSlot } from '../sim/defs';
import {
  DEFAULT_PORT,
  MSG,
  ROOM_NAME,
  fromUnitSnapshot,
  type JoinOptions,
  type PickMessage,
  type SelectState,
  type Snapshot,
  type Welcome,
} from '../net/protocol';
import type { LastSeen } from '../sim/knowledge';
import { clamp, dist, lerpVec, normalize, sub, type Vec } from '../sim/math';
import type { Sight } from '../sim/sight';
import { ZoneClock } from './zoneClock';
import { isChampion, isHiddenFrom, type GameView, type PlayerCommand, type Projectile, type Shadow, type SimEvent, type Team, type Unit, type WindWall, type Zone } from '../sim/world';
import { CosmeticMissiles } from './cosmetic';
import { Predictor } from './prediction';
import { Smoothing } from './smoothing';
import type { Lobby, Session } from './session';

/** Further behind than this (in ticks) and the render clock jumps ahead instead of easing. */
const RESYNC_TICKS = 4;
const MAX_FRAMES = 60;
const SNAP_DISTANCE = 200;
/** Idle clients still ping this often so the prediction offset tracks latency changes. */
const CALIBRATE_SECONDS = 1;
/** Your own events that prediction shows instantly; the server's later copies are dropped. */
const PREDICTED_EVENTS = new Set<SimEvent['type']>([
  'attackStart',
  'attackFired',
  'attackCanceled',
  'castStart',
  'castFired',
  'blink',
  'swap',
  'slash',
  'thrust',
  'lastBreath',
  'beam',
  'potion',
  'wardPlaced',
]);

interface Frame {
  tick: number;
  units: Map<number, Vec>;
  projectiles: Map<number, Vec>;
  shadows: Map<number, Vec>;
}

class MirrorView implements GameView {
  units = new Map<number, Unit>();
  projectiles: Projectile[] = [];
  shadows: Shadow[] = [];
  walls: WindWall[] = [];
  zones: Zone[] = [];
  sights: Sight[] = [];

  isAlive(u: Unit): boolean {
    return u.respawnIn <= 0;
  }

  /** The server only sends what your side sees. */
  canSee(team: Team, u: Unit): boolean {
    return !isHiddenFrom(u, team);
  }
}

export function defaultServerUrl(): string {
  return import.meta.env.VITE_SERVER_URL ?? `${location.protocol}//${location.hostname}:${DEFAULT_PORT}`;
}

/** How to get into a room. */
export interface ConnectOptions {
  /**
   * duel: matchmaking with anyone; practice: alone with the server's bot; create: a private
   * room with a 4-digit code; join: the room with that `code`.
   */
  mode: 'duel' | 'practice' | 'create' | 'join';
  code?: string;
  /** create and practice: the level both champions start at (default 1). */
  startLevel?: StartLevel;
  /** Client-side prediction of your own champion (default on). */
  predict?: boolean;
  /** connect() locks this champion in at once (default: the first playable). */
  champ?: string;
  summoners?: Record<SummonerSlot, SummonerId>;
}

/**
 * Mirrors the authoritative server. Other units are drawn from interpolated snapshots
 * a little in the past (see Smoothing). Your own champion is predicted (see Predictor) so it
 * responds instantly, unless prediction is turned off for comparison.
 */
export class OnlineSession implements Session, Lobby {
  readonly view = new MirrorView();
  missing: readonly LastSeen[] = [];
  playerId = -1;
  tickRate = 30;
  private frames: Frame[] = [];
  private pending: { tick: number; event: SimEvent }[] = [];
  private latestTick = -1;
  private renderTick = -1;
  private readonly smoothing = new Smoothing();
  private from: Frame | null = null;
  private to: Frame | null = null;
  private alpha = 0;
  private disconnected = false;
  private predictor: Predictor | null = null;
  private readonly cosmetic = new CosmeticMissiles();
  private serverProjectiles: Projectile[] = [];
  private serverShadows: Shadow[] = [];
  private readonly zoneClock = new ZoneClock();
  private calibrateIn = 0;

  /** Joins a room and goes straight through champion select with `how.champ`. */
  static async connect(endpoint: string, how: ConnectOptions = { mode: 'duel' }): Promise<OnlineSession> {
    const session = await OnlineSession.join(endpoint, how);
    session.pick({ champ: how.champ ?? PLAYABLE[0].id, lock: true });
    await session.ready;
    return session;
  }

  /** Joins a room in champion select; `ready` resolves when the match starts. */
  static async join(endpoint: string, how: ConnectOptions = { mode: 'duel' }): Promise<OnlineSession> {
    const client = new Client(endpoint);
    const { mode, summoners } = how;
    const options: JoinOptions = { summoners };
    let room: Room;
    if (mode === 'practice') room = await client.create(ROOM_NAME, { ...options, practice: true, startLevel: how.startLevel });
    else if (mode === 'create') room = await client.create(ROOM_NAME, { ...options, privateRoom: true, startLevel: how.startLevel });
    else if (mode === 'join') room = await client.joinById(how.code ?? '', options);
    else room = await client.joinOrCreate(ROOM_NAME, options);
    const code = mode === 'create' || mode === 'join' ? room.roomId : null;
    return new OnlineSession(room, mode === 'practice', how.predict ?? true, code);
  }

  readonly ready: Promise<Session>;
  selectState: SelectState | null = null;
  private readonly selectListeners: ((state: SelectState) => void)[] = [];

  private constructor(
    private readonly room: Room,
    private readonly practice: boolean,
    private readonly predict: boolean,
    /** The 4-digit code of a code room ("Create a room" / "Join"), or null. */
    readonly roomCode: string | null = null,
  ) {
    // Register every handler before the first await so no early snapshot is dropped.
    room.onMessage(MSG.snapshot, (s: Snapshot) => this.onSnapshot(s));
    room.onMessage(MSG.select, (s: SelectState) => {
      this.selectState = s;
      for (const listener of this.selectListeners) listener(s);
    });
    this.ready = new Promise((resolve, reject) => {
      room.onLeave(() => {
        this.disconnected = true;
        reject(new Error('Left the room before the match started'));
      });
      room.onMessage(MSG.welcome, (w: Welcome) => {
        this.playerId = w.unitId;
        this.tickRate = w.tickRate;
        this.predictor = new Predictor(w.unitId, w.tickRate);
        resolve(this);
      });
    });
    // Leaving after the match started rejects nothing anyone waits on.
    this.ready.catch(() => {});
  }

  onSelect(listener: (state: SelectState) => void): void {
    this.selectListeners.push(listener);
  }

  pick(msg: PickMessage): void {
    if (!this.disconnected) this.room.send(MSG.pick, msg);
  }

  leave(): Promise<number> {
    return this.room.leave();
  }

  send(cmd: PlayerCommand): void {
    // Commands always go through the predictor: it numbers them, even with prediction off.
    if (this.predictor && !this.disconnected) this.room.send(MSG.command, this.predictor.issue(cmd));
  }

  update(dt: number): SimEvent[] {
    if (this.latestTick < 0) return [];

    // Advance the render clock, easing it toward "newest - delay" to absorb jitter.
    // It never jumps back: too far ahead, it just runs slower for a moment.
    const target = this.latestTick - this.smoothing.delay;
    this.renderTick += dt * this.tickRate;
    if (this.renderTick < 0 || target - this.renderTick > RESYNC_TICKS) this.renderTick = target;
    else this.renderTick += (target - this.renderTick) * Math.min(1, dt * 2);
    this.renderTick = Math.min(this.renderTick, this.latestTick);

    this.view.zones = this.zoneClock.at(this.renderTick, this.tickRate);

    while (this.frames.length >= 2 && this.frames[1].tick <= this.renderTick) this.frames.shift();
    this.from = this.frames[0] ?? null;
    this.to = this.frames[1] ?? this.from;
    this.alpha =
      this.from && this.to && this.to.tick > this.from.tick
        ? clamp((this.renderTick - this.from.tick) / (this.to.tick - this.from.tick), 0, 1)
        : 1;

    // Release events in step with what is drawn, so a hit number appears when the missile lands.
    const ready: SimEvent[] = [];
    while (this.pending.length && this.pending[0].tick <= this.renderTick) {
      const event = this.pending.shift()!.event;
      if (!(this.predict && this.isOwnPredicted(event))) ready.push(event);
    }

    if (this.predictor) {
      this.predictor.update(dt);
      this.calibrateIn -= dt;
      if (this.calibrateIn <= 0 && !this.disconnected) {
        this.room.send(MSG.command, this.predictor.calibration());
        this.calibrateIn = CALIBRATE_SECONDS;
      }
      this.showPrediction();
      const predicted = this.predictor.drainEvents();
      if (this.predict) {
        for (const event of predicted) this.spawnCosmetic(event);
        ready.push(...predicted);
      }
    }
    this.cosmetic.update(dt, this.view.units.values(), (u) => this.renderPos(u));
    this.showProjectiles();
    this.showShadows();
    return ready;
  }

  renderPos(u: Unit): Vec {
    if (this.predict && u.id === this.playerId) {
      const predicted = this.predictor?.renderPos();
      if (predicted) return predicted;
    }
    return this.interpolate(this.from?.units.get(u.id), this.to?.units.get(u.id)) ?? u.pos;
  }

  shadowPos(s: Shadow): Vec {
    if (this.predict && s.ownerId === this.playerId) return s.pos; // predicted, already current
    return this.interpolate(this.from?.shadows.get(s.id), this.to?.shadows.get(s.id)) ?? s.pos;
  }

  projectilePos(p: Projectile): Vec {
    if (p.id < 0) return p.pos; // cosmetic: already advanced per frame
    return this.interpolate(this.from?.projectiles.get(p.id), this.to?.projectiles.get(p.id)) ?? p.pos;
  }

  status(): string {
    const s = t().status;
    if (this.disconnected) return s.disconnected;
    const mode = this.practice ? s.practice : s.duel;
    const waiting = this.waitingForOpponent() ? ` · ${s.waiting}` : '';
    const ms = this.predictor?.roundTrip;
    const rtt = ms === null || ms === undefined ? '…' : `~${Math.round(ms)} ms`;
    const prediction = this.predict ? s.predictionOn : s.predictionOff;
    return `${mode} · ${s.room(this.room.roomId)}${waiting}\n${s.roundTrip(rtt)} · ${prediction}`;
  }

  /**
   * True until a second champion is in the match (never in practice: the bot is there).
   * Once both have been in, an opponent who leaves has forfeited: nobody is coming.
   */
  private waitingForOpponent(): boolean {
    if (this.practice || this.disconnected || this.matched) return false;
    this.matched = [...this.view.units.values()].filter(isChampion).length + this.missing.length >= 2;
    return !this.matched;
  }
  private matched = false;

  banner(): string | null {
    if (!this.waitingForOpponent()) return null;
    return this.roomCode
      ? `${t().status.roomCode(this.roomCode)}\n${t().status.share}`
      : t().status.waitingBanner;
  }

  private interpolate(a: Vec | undefined, b: Vec | undefined): Vec | null {
    if (a && b) return dist(a, b) < SNAP_DISTANCE ? lerpVec(a, b, this.alpha) : b;
    return b ?? a ?? null;
  }

  private onSnapshot(s: Snapshot): void {
    if (s.tick <= this.latestTick) return;
    this.latestTick = s.tick;
    this.smoothing.onSnapshot(s.tick, (performance.now() / 1000) * this.tickRate);
    this.view.units = new Map(s.units.map((u) => [u.id, fromUnitSnapshot(u)]));
    this.serverProjectiles = s.projectiles;
    this.serverShadows = s.shadows;
    this.view.walls = s.walls ?? [];
    this.view.sights = s.sights ?? [];
    this.missing = s.missing ?? [];
    this.zoneClock.onSnapshot(s.tick, s.zones ?? [], this.tickRate, Math.max(this.renderTick, s.tick - this.smoothing.delay - RESYNC_TICKS));
    this.showProjectiles();
    this.frames.push({
      tick: s.tick,
      units: new Map(s.units.map((u) => [u.id, u.pos])),
      projectiles: new Map(s.projectiles.map((p) => [p.id, p.pos])),
      shadows: new Map(s.shadows.map((sh) => [sh.id, sh.pos])),
    });
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
    for (const event of s.events) this.pending.push({ tick: s.tick, event });
    this.predictor?.onSnapshot(s);
    this.showPrediction();
    this.showShadows();
  }

  /** Others' shadows from snapshots; yours from the prediction, so swaps land where you see them. */
  private showShadows(): void {
    const own = this.predict && this.predictor ? this.predictor.shadows() : [];
    const others = this.serverShadows.filter((sh) => !(this.predict && sh.ownerId === this.playerId));
    this.view.shadows = [...others, ...own];
  }

  private isOwnPredicted(event: SimEvent): boolean {
    return PREDICTED_EVENTS.has(event.type) && 'unitId' in event && event.unitId === this.playerId;
  }

  /** Your released attacks and skillshots fly immediately as local, visual-only missiles. */
  private spawnCosmetic(event: SimEvent): void {
    const me = this.view.units.get(this.playerId);
    if (!me) return;
    if (event.type === 'attackFired' && me.def.attackProjectileSpeed > 0) {
      this.cosmetic.attack(me, event.targetId, this.renderPos(me));
    } else if (event.type === 'castFired') {
      const ability = me.def.abilities[event.slot];
      if (ability?.kind === 'sonicWave') {
        this.cosmetic.sonicWave(me, event.slot, ability, this.renderPos(me), event.dir);
        return;
      }
      if (ability?.kind !== 'skillshot') return;
      this.cosmetic.skillshot(me, event.slot, ability, this.renderPos(me), event.dir);
      // Your shadows throw their copies at the same point.
      if (!me.def.shadowMimics?.includes(event.slot)) return;
      for (const sh of this.predictor?.shadows() ?? []) {
        const dir = normalize(sub(event.target, sh.pos));
        this.cosmetic.skillshot(me, event.slot, ability, sh.pos, dir.x || dir.y ? dir : event.dir, true);
      }
    }
  }

  /**
   * Server missiles, minus the ones of yours already drawn as cosmetic copies. Only kinds
   * that get a copy are hidden: anything else (a whirlwind, say) still flies from the server.
   */
  private showProjectiles(): void {
    const me = this.view.units.get(this.playerId);
    const copied = (p: Projectile) => {
      if (p.kind !== 'skillshot') return p.source === 'attack';
      const kind = me?.def.abilities[p.slot]?.kind;
      return (kind === 'skillshot' && !p.knockup) || (kind === 'sonicWave' && !!p.sonicMark);
    };
    const hideOwn = (p: Projectile) => this.predict && p.ownerId === this.playerId && copied(p);
    this.view.projectiles = [...this.serverProjectiles.filter((p) => !hideOwn(p)), ...this.cosmetic.list];
  }

  /**
   * Swaps the predicted champion into the view, so the HUD shows instant cooldowns and windups
   * too, and adds a ward placed a moment ago.
   */
  private showPrediction(): void {
    const predicted = this.predict ? this.predictor?.unit() : null;
    if (predicted) this.view.units.set(this.playerId, predicted);
    if (!this.predict) return;
    for (const id of this.view.units.keys()) if (id < 0) this.view.units.delete(id);
    for (const ward of this.predictor?.wards() ?? []) this.view.units.set(ward.id, ward);
  }
}
