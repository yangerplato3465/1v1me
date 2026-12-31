import { BOT_SUMMONERS, PracticeBot } from '../sim/bot';
import { FOUNTAINS, PLAYABLE, START_LEVEL, TICK_RATE, WAYFINDER, type ChampionDef, type StartLevel, type SummonerId, type SummonerSlot } from '../sim/defs';
import { Knowledge } from '../sim/knowledge';
import { Lane } from '../sim/lane';
import { World, type Team } from '../sim/world';
import { ChampSelect, type SelectTiming } from './champSelect';
import { parseCommandMessage, parsePick, toUnitSnapshot, type SelectState, type Snapshot, type Welcome } from './protocol';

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
}

const BOT_SEAT = 'bot';

interface Seat {
  unitId: number;
  team: Team;
  lastSeq: number;
  lastSeqTick: number;
}

/**
 * The authoritative match, independent of Colyseus: seats, command intake and the tick.
 * DuelRoom wires it to the network; tests drive it directly.
 */
export class Authority {
  readonly world = new World();
  readonly lane: Lane | null;
  /** The level champions spawn at on the lane; set it before the match starts. */
  startLevel: StartLevel = START_LEVEL;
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
    this.seats.set(seatId, { unitId: -1, team, lastSeq: -1, lastSeqTick: -1 });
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

  selectStateFor(seatId: string): SelectState | null {
    return this.select ? { ...this.select.stateFor(seatId), startLevel: this.startLevel } : null;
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
    this.seats.set(seatId, { unitId: unit.id, team, lastSeq: -1, lastSeqTick: -1 });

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

  receive(seatId: string, raw: unknown): void {
    const seat = this.seats.get(seatId);
    const msg = parseCommandMessage(raw);
    if (!seat || seat.unitId < 0 || !msg || msg.seq <= seat.lastSeq) return;
    seat.lastSeq = msg.seq;
    seat.lastSeqTick = this.tick + 1;
    // The unit is always the sender's own; nothing in the message can choose it.
    if (msg.cmd) this.world.issue({ ...msg.cmd, unitId: seat.unitId });
  }

  /** Advances one tick and returns the whole match (see snapshotFor), or null during champion select. */
  step(dt: number): Snapshot | null {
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
      you: { ack: seat.lastSeq, ackTick: seat.lastSeqTick, order, postponed, autoAttack, holdPosition },
    };
  }
}
