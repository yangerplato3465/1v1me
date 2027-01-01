import { t } from './i18n';
import { Client, CloseCode, type Room } from '@colyseus/sdk';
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
import { NO_SCORE, isChampion, isHiddenFrom, type GameView, type PlayerCommand, type Projectile, type Score, type Shadow, type SimEvent, type Team, type Unit, type WindWall, type Zone } from '../sim/world';
import { CosmeticMissiles } from './cosmetic';
import { Predictor } from './prediction';
import { clearRejoin, saveRejoin, type Rejoin } from './rejoin';
import { Smoothing } from './smoothing';
import type { Lobby, Session } from './session';

/** Further behind than this (in ticks) and the render clock jumps ahead instead of easing. */
const RESYNC_TICKS = 4;
const MAX_FRAMES = 60;
const SNAP_DISTANCE = 200;
/** Idle clients still ping this often so the prediction offset tracks latency changes. */
const CALIBRATE_SECONDS = 1;
/** The server sends something 30 times a second: this many seconds without is a dead connection, even if nobody has said so. */
const SILENCE_SECONDS = 4;
/** And this many for one try at getting back in. */
const TRY_SECONDS = 8;
/** When to stop trying: a little after the server has (see HoldTiming). */
const GIVE_UP_SECONDS = 40;
const GIVE_UP_HOST_SECONDS = 310;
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
  /** Playing by touch, which the other player gets to see. */
  touch?: boolean;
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
  /** Out of the room for good. */
  private disconnected = false;
  /** The connection is lost for the moment; the room keeps the seat for a while. */
  private dropped = false;
  /** Seconds since the last word from the server, and since the connection was lost. */
  private silent = 0;
  private gone = 0;
  private readonly linkListeners: ((up: boolean) => void)[] = [];
  private readonly watch = setInterval(() => this.watchConnection(), 1000);
  private scores = new Map<number, Score>();
  private touching: readonly number[] = [];
  private enemyAway: number | null = null;
  private over = false;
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
    const options: JoinOptions = { summoners, touch: how.touch };
    let room: Room;
    if (mode === 'practice') room = await client.create(ROOM_NAME, { ...options, practice: true, startLevel: how.startLevel });
    else if (mode === 'create') room = await client.create(ROOM_NAME, { ...options, privateRoom: true, startLevel: how.startLevel });
    else if (mode === 'join') room = await client.joinById(how.code ?? '', options);
    else room = await client.joinOrCreate(ROOM_NAME, options);
    const code = mode === 'create' || mode === 'join' ? room.roomId : null;
    return new OnlineSession(room, mode === 'practice', how.predict ?? true, code);
  }

  /** Takes back the seat this page had before it was reloaded, in champion select or in the match. */
  static async rejoin(endpoint: string, { token, practice, code }: Rejoin, predict = true): Promise<OnlineSession> {
    const session = new OnlineSession(await new Client(endpoint).reconnect(token), practice, predict, code);
    session.room.send(MSG.rejoin);
    // Whichever comes first tells which of the two it is.
    await Promise.race([session.ready, new Promise<void>((resolve) => session.onSelect(() => resolve()))]);
    return session;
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
    // The SDK reconnects by itself: right away, then every 2 s. How long for is up to watchConnection.
    Object.assign(room.reconnection, { minUptime: 0, maxDelay: 2000, maxRetries: Infinity });
    // Register every handler before the first await so no early snapshot is dropped.
    room.onMessage(MSG.snapshot, (s: Snapshot) => {
      this.silent = 0;
      this.onSnapshot(s);
    });
    room.onMessage(MSG.select, (s: SelectState) => {
      this.silent = 0;
      const first = !this.selectState;
      const moved = s.phase !== this.selectState?.phase;
      this.selectState = s;
      if (first) this.tellLoaded();
      if (moved) this.keepSeat();
      for (const listener of this.selectListeners) listener(s);
    });
    // Called again for every try that fails.
    room.onDrop(() => {
      this.silent = 0;
      this.setDropped(true);
    });
    room.onReconnect(() => {
      // The SDK isn't done with this message yet: the new token, and being able to send, come right after.
      queueMicrotask(() => {
        this.silent = 0;
        this.setDropped(false);
        this.keepSeat();
        if (this.predictor) return;
        // The match may have started meanwhile. If not, it waits again until told that this page is ready.
        room.send(MSG.rejoin);
        this.tellLoaded();
      });
    });
    this.ready = new Promise((resolve, reject) => {
      this.giveUp = () => {
        this.disconnected = true;
        clearInterval(this.watch);
        clearRejoin();
        reject(new Error('Left the room before the match started'));
      };
      room.onLeave(() => this.giveUp());
      room.onMessage(MSG.welcome, (w: Welcome) => {
        if (this.predictor) return;
        this.playerId = w.unitId;
        this.tickRate = w.tickRate;
        this.predictor = new Predictor(w.unitId, w.tickRate);
        this.keepSeat();
        resolve(this);
      });
    });
    // Leaving after the match started rejects nothing anyone waits on.
    this.ready.catch(() => {});
  }

  private giveUp: () => void = () => {};

  get started(): boolean {
    return this.predictor !== null;
  }

  onSelect(listener: (state: SelectState) => void): void {
    this.selectListeners.push(listener);
  }

  onLink(listener: (up: boolean) => void): void {
    this.linkListeners.push(listener);
  }

  /** What is sent while the connection is lost would only arrive when it no longer makes sense. */
  private get connected(): boolean {
    return !this.disconnected && !this.dropped;
  }

  pick(msg: PickMessage): void {
    if (this.connected) this.room.send(MSG.pick, msg);
  }

  /** What the page said last; null until it does, and then nobody waits for it. */
  private percent: number | null = null;

  loaded(percent: number): void {
    this.percent = percent;
    this.tellLoaded();
  }

  private tellLoaded(): void {
    if (this.percent !== null && this.connected && this.selectState && !this.olderServer) this.room.send(MSG.loaded, this.percent);
  }

  /** Right after an update the server can still be the one before, which throws us out for a message it doesn't know. */
  private get olderServer(): boolean {
    return !!this.selectState?.you && this.selectState.you.loaded === undefined;
  }

  setTouch(touch: boolean): void {
    if (this.connected && !this.olderServer) this.room.send(MSG.touch, touch);
  }

  async leave(): Promise<void> {
    clearRejoin();
    if (this.connected) await this.room.leave();
    else this.stopTrying();
  }

  send(cmd: PlayerCommand): void {
    // Commands always go through the predictor: it numbers them, even with prediction off.
    if (this.predictor && this.connected) this.room.send(MSG.command, this.predictor.issue(cmd));
  }

  // --- losing the connection, and getting it back ---------------------------

  get lost(): boolean {
    return this.disconnected && !this.over;
  }

  private setDropped(dropped: boolean): void {
    if (dropped === this.dropped) return;
    this.dropped = dropped;
    this.gone = 0;
    // Measures the clocks' offset again at once.
    this.calibrateIn = 0;
    for (const listener of this.linkListeners) listener(!dropped);
  }

  /** Alone in a room. Without a code nobody's seat is kept there (see Authority.drop). */
  private get waitingAlone(): boolean {
    return this.selectState?.phase === 'waiting' && !this.predictor;
  }

  /** Remembers the way back for a reloaded page, and reconnects if the connection is lost: both only where the seat is kept. */
  private keepSeat(): void {
    const kept = !this.over && (!this.waitingAlone || this.roomCode !== null);
    this.room.reconnection.enabled = kept;
    if (kept) saveRejoin({ token: this.room.reconnectionToken, practice: this.practice, code: this.roomCode });
    else clearRejoin();
  }

  /** Once a second. Counted here rather than by the clock, which goes on while a phone has the page asleep. */
  private watchConnection(): void {
    this.silent++;
    if (this.dropped) {
      this.gone++;
      if (this.gone > (this.waitingAlone ? GIVE_UP_HOST_SECONDS : GIVE_UP_SECONDS)) return this.stopTrying();
    }
    if (this.silent <= (this.dropped ? TRY_SECONDS : SILENCE_SECONDS) || !this.room.reconnection.enabled) return;
    // Open or opening, yet nothing comes: start over. Between two tries there is nothing to close.
    const { ws } = this.room.connection.transport as { ws?: WebSocket };
    if (ws && ws.readyState <= WebSocket.OPEN) this.room.connection.close(CloseCode.MAY_TRY_RECONNECT);
  }

  private stopTrying(): void {
    this.room.reconnection.maxRetries = 0;
    this.giveUp();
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
      if (this.calibrateIn <= 0 && this.connected) {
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

  score(unitId: number): Readonly<Score> {
    return this.scores.get(unitId) ?? NO_SCORE;
  }

  byTouch(unitId: number): boolean {
    return this.touching.includes(unitId);
  }

  status(): string {
    const s = t().status;
    if (this.disconnected) return s.disconnected;
    if (this.dropped) return s.reconnecting;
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
    const s = t().status;
    if (this.over || this.disconnected) return null;
    if (this.dropped) return `${s.connectionLost}\n${s.reconnecting}`;
    if (this.enemyAway !== null) return `${s.enemyAway}\n${s.enemyAwayNote(this.enemyAway)}`;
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
    this.scores = new Map(s.scores);
    this.touching = s.touch ?? [];
    this.enemyAway = s.enemyAway ?? null;
    if (s.over && !this.over) {
      this.over = true;
      this.keepSeat();
      // It ended while the connection was lost: the news still has to be told.
      if (!s.events.some((e) => e.type === 'gameOver')) this.pending.push({ tick: s.tick, event: { type: 'gameOver', ...s.over } });
    }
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
