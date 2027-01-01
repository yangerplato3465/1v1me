import { BOT_SUMMONERS, PracticeBot } from '../sim/bot';
import { FOUNTAINS, PLAYABLE, START_LEVEL, TICK_RATE, WAYFINDER, type ChampionDef, type StartLevel, type SummonerId, type SummonerSlot } from '../sim/defs';
import { Knowledge } from '../sim/knowledge';
import { Lane } from '../sim/lane';
import { World, type Team } from '../sim/world';
import { ChampSelect, type SelectTiming } from './champSelect';
import { parseCommandMessage, parseLoaded, parsePick, toUnitSnapshot, type SelectState, type Snapshot, type Welcome } from './protocol';

export interface HoldTiming {
  /** Seconds a player who lost the connection has to come back before it counts as leaving. */
  match: number;
  /** The same for someone alone in a code room: a phone drops the page while they send a friend the code. */
  host: number;
}
const HOLD: HoldTiming = { match: 30, host: 300 };

export interface AuthorityOptions {
  /**
   * The lane match (default true): turrets, minion waves, and champions starting at
   * `startLevel` with their skill points unspent. Tests of other systems turn it off, which gives a
   * sandbox with every ability at rank 1.
   */
  lane?: boolean;
  /**
   * Champion select before the fight (see enter). Off by default, where join spawns at once.
   */
  champSelect?: SelectTiming;
  hold?: Partial<HoldTiming>;
}

const BOT_SEAT = 'bot';

interface Seat {
  unitId: number;
  team: Team;
  lastSeq: number;
  lastSeqTick: number;
  touch: boolean;
  /** Seconds left to come back, for a player who lost the connection. */
  away: number | null;
}
const newSeat = (unitId: number, team: Team): Seat => ({ unitId, team, lastSeq: -1, lastSeqTick: -1, touch: false, away: null });

/**
 * The authoritative match, independent of Colyseus: seats, command intake and the tick.
 * DuelRoom wires it to the network; tests drive it directly.
 */
export class Authority {
  readonly world = new World();
  readonly lane: Lane | null;
  /** The level champions spawn at on the lane; set it before the match starts. */
  startLevel: StartLevel = START_LEVEL;
  /** A code room: whoever made it is waited for even when alone. */
  codeRoom = false;
  private readonly hold: HoldTiming;
  private readonly seats = new Map<string, Seat>();
  /** What each side knows. */
  private readonly known: Partial<Record<Team, Knowledge>> = {};
  private bot: PracticeBot | null = null;
  /** Minions start marching once both champions are in. */
  private started = false;
  /** Last simulated tick. Commands received now are first simulated in tick + 1. */
  private tick = 0;
  /** Champion select, until the match starts; null once it has (or without one). */
  private select: ChampSelect | null;
  private practice = false;
  private welcomes: [string, Welcome][] = [];

  constructor(options: AuthorityOptions = {}) {
    this.lane = options.lane === false ? null : new Lane(this.world);
    this.select = options.champSelect ? new ChampSelect(options.champSelect) : null;
    this.hold = { ...HOLD, ...options.hold };
  }

  /** Seats taken, those of players who lost the connection included. */
  get seatCount(): number {
    return this.seats.size;
  }

  /** True until champion select is over (always false without one). */
  get selecting(): boolean {
    return this.select !== null;
  }

  private freeTeam(): Team {
    const taken = new Set([...this.seats.values()].map((s) => s.team));
    return taken.has('blue') ? 'red' : 'blue';
  }

  /**
   * Takes a seat in champion select. `champ` locks that champion at once. Practice adds the
   * bot, locked in as the Wayfinder until the player picks another for it. The seat's Welcome comes out of drainWelcomes when the match starts.
   */
  enter(seatId: string, practice = false, summoners?: Record<SummonerSlot, SummonerId>, champ?: string): void {
    if (!this.select) {
      this.welcomes.push([seatId, this.join(seatId, practice, champ, summoners)]);
      return;
    }
    const team = this.freeTeam();
    this.seats.set(seatId, newSeat(-1, team));
    // Someone is waiting now: a host who is away no longer has all that time.
    for (const seat of this.seats.values()) if (seat.away !== null && this.seats.size > 1) seat.away = Math.min(seat.away, this.hold.match);
    this.select.add(seatId, team, summoners);
    if (practice) {
      this.practice = true;
      this.select.add(BOT_SEAT, team === 'blue' ? 'red' : 'blue', BOT_SUMMONERS, WAYFINDER.id);
    }
    if (champ) this.select.pick(seatId, { champ, lock: true });
  }

  /** A champion select message from a seat. */
  pick(seatId: string, raw: unknown): void {
    const msg = parsePick(raw);
    if (msg) this.select?.pick(seatId, msg);
  }

  /** How much of the match a player's page has loaded: it doesn't start before both have everything, or only after a while. */
  setLoaded(seatId: string, raw: unknown): void {
    const percent = parseLoaded(raw);
    if (percent !== null) this.select?.setLoaded(seatId, percent);
  }

  selectStateFor(seatId: string): SelectState | null {
    if (!this.select) return null;
    const state = this.select.stateFor(seatId);
    const enemy = this.enemyOf(seatId);
    if (state.enemy && enemy) state.enemy = { ...state.enemy, touch: enemy.touch, away: enemy.away !== null };
    return { ...state, startLevel: this.startLevel };
  }

  private enemyOf(seatId: string): Seat | undefined {
    for (const [id, seat] of this.seats) if (id !== seatId) return seat;
    return undefined;
  }

  /** Welcomes for seats whose champion just spawned. */
  drainWelcomes(): [string, Welcome][] {
    const out = this.welcomes;
    this.welcomes = [];
    return out;
  }

  /** Champion select is over: every seat's champion spawns, and the bot's. */
  private startMatch(select: ChampSelect): void {
    this.select = null;
    const progression = this.lane ? { level: this.startLevel } : undefined;
    for (const pick of select.seats) {
      if (pick.bot) continue;
      const seat = this.seats.get(pick.id);
      if (!seat) continue;
      const def = PLAYABLE.find((c) => c.id === pick.champ) ?? PLAYABLE[0];
      const unit = this.world.addUnit(def, seat.team, FOUNTAINS[seat.team], progression);
      unit.summoners = { ...pick.summoners };
      seat.unitId = unit.id;
      this.welcomes.push([pick.id, { unitId: unit.id, tickRate: TICK_RATE }]);
    }
    const human = [...this.seats.values()][0];
    const botPick = select.seats.find((s) => s.bot);
    const opponent = PLAYABLE.find((c) => c.id === botPick?.champ) ?? WAYFINDER;
    if (this.practice && human) this.addBot(human.team === 'blue' ? 'red' : 'blue', human.unitId, opponent);
    this.started = true;
  }

  private addBot(botTeam: Team, targetId: number, def: ChampionDef = WAYFINDER): void {
    const progression = this.lane ? { level: this.startLevel } : undefined;
    const botUnit = this.world.addUnit(def, botTeam, FOUNTAINS[botTeam], progression);
    botUnit.summoners = { ...BOT_SUMMONERS };
    botUnit.autoAttack = true;
    this.bot = new PracticeBot(this.world, botUnit.id, targetId);
  }

  /** Spawns at once, without champion select. */
  join(seatId: string, practice = false, champ?: string, summoners?: Record<SummonerSlot, SummonerId>): Welcome {
    const team = this.freeTeam();
    const def = PLAYABLE.find((c) => c.id === champ) ?? PLAYABLE[0];
    const progression = this.lane ? { level: this.startLevel } : undefined;
    const unit = this.world.addUnit(def, team, FOUNTAINS[team], progression);
    if (summoners) unit.summoners = { ...summoners };
    this.seats.set(seatId, newSeat(unit.id, team));

    if (practice && !this.bot) {
      this.addBot(team === 'blue' ? 'red' : 'blue', unit.id);
    }
    if (this.bot || this.seats.size >= 2) this.started = true;
    return { unitId: unit.id, tickRate: TICK_RATE };
  }

  leave(seatId: string): void {
    const seat = this.seats.get(seatId);
    this.seats.delete(seatId);
    this.select?.remove(seatId);
    if (!seat || seat.unitId < 0) return;
    // Leaving a match in progress loses it, so quitting can't dodge a defeat. (Leaving
    // champion select just reopens the room.)
    if (this.started) this.world.concede(seat.team);
    this.world.removeUnit(seat.unitId);
  }

  /**
   * A player lost the connection. True if their seat is kept for a while (see HoldTiming): the
   * match goes on without them, except against the bot, which waits. False: they are as good as gone.
   */
  drop(seatId: string): boolean {
    const seat = this.seats.get(seatId);
    if (!seat || this.world.result) return false;
    const alone = this.selecting && !this.practice && this.seats.size < 2;
    if (alone && !this.codeRoom) return false; // nobody should be matched with someone who isn't there
    seat.away = alone ? this.hold.host : this.hold.match;
    this.select?.unload(seatId);
    return true;
  }

  /** They are back in time. */
  back(seatId: string): void {
    const seat = this.seats.get(seatId);
    if (seat) seat.away = null;
  }

  /** Seats whose players have been gone too long. The caller lets go of them with leave. */
  get overdue(): string[] {
    return [...this.seats].filter(([, seat]) => seat.away !== null && seat.away <= 0).map(([id]) => id);
  }

  /** A reloaded page starts over with its command numbers, and needs its Welcome if the match is on. */
  rejoin(seatId: string): Welcome | null {
    const seat = this.seats.get(seatId);
    if (!seat) return null;
    seat.lastSeq = seat.lastSeqTick = -1;
    this.select?.unload(seatId);
    return seat.unitId < 0 ? null : { unitId: seat.unitId, tickRate: TICK_RATE };
  }

  setTouch(seatId: string, touch: boolean): void {
    const seat = this.seats.get(seatId);
    if (seat) seat.touch = touch;
  }

  receive(seatId: string, raw: unknown): void {
    const seat = this.seats.get(seatId);
    const msg = parseCommandMessage(raw);
    if (!seat || seat.unitId < 0 || !msg || msg.seq <= seat.lastSeq) return;
    seat.lastSeq = msg.seq;
    seat.lastSeqTick = this.tick + 1;
    // The unit is always the sender's own; nothing in the message can choose it.
    if (msg.cmd) this.world.issue({ ...msg.cmd, unitId: seat.unitId });
  }

  /** Advances one tick and returns the whole match (see snapshotFor), or null during champion select and while the bot waits for you. */
  step(dt: number): Snapshot | null {
    for (const seat of this.seats.values()) if (seat.away !== null) seat.away -= dt;
    if (this.practice && [...this.seats.values()].some((s) => s.away !== null)) return null;
    if (this.select) {
      const select = this.select;
      if (select.update(dt)) this.startMatch(select);
      return null;
    }
    this.tick++;
    if (this.started) this.lane?.update(dt);
    this.bot?.update(dt);
    this.world.step(dt);
    return {
      tick: this.tick,
      units: [...this.world.units.values()].map(toUnitSnapshot),
      projectiles: this.world.projectiles,
      shadows: this.world.shadows,
      walls: this.world.walls,
      zones: this.world.zones,
      sights: this.world.sights,
      events: this.world.drainEvents(),
      scores: [...this.world.scores],
      ...(this.world.result ? { over: this.world.result } : {}),
    };
  }

  /** What this seat may know: the part of the match its side can see, plus its private part (acks and its own order). Call it once a tick. */
  snapshotFor(seatId: string, shared: Snapshot): Snapshot {
    const seat = this.seats.get(seatId);
    const unit = seat && this.world.units.get(seat.unitId);
    if (!seat || !unit) return shared;
    const { order, postponed, autoAttack, holdPosition } = unit;
    const known = (this.known[seat.team] ??= new Knowledge(this.world, seat.team));
    known.update();
    const { projectiles, shadows, walls, zones, sights, missing } = known;
    const away = this.enemyOf(seatId)?.away ?? null;
    const touch = [...this.seats.values()].filter((s) => s.touch).map((s) => s.unitId);
    return {
      tick: shared.tick,
      units: shared.units.filter((u) => known.units.has(u.id)),
      projectiles: [...projectiles],
      shadows: [...shadows],
      walls: [...walls],
      zones: [...zones],
      sights: [...sights],
      ...(missing.length ? { missing } : {}),
      events: known.events(shared.events),
      scores: shared.scores.map(([id, score]) => [id, id === unit.id ? score : { ...score, gold: 0 }]),
      ...(shared.over ? { over: shared.over } : {}),
      ...(away !== null && !shared.over ? { enemyAway: Math.max(0, Math.ceil(away)) } : {}),
      ...(touch.length ? { touch } : {}),
      you: { ack: seat.lastSeq, ackTick: seat.lastSeqTick, order, postponed, autoAttack, holdPosition },
    };
  }
}
