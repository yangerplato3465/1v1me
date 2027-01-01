import { DEFAULT_SUMMONERS, PLAYABLE, type SummonerId, type SummonerSlot } from '../sim/defs';
import type { Team } from '../sim/world';
import type { PickMessage, SeatView, SelectState } from './protocol';

/** LoL-style blind pick: both players choose at once and can't see the other's champion. */
export const SELECT_SECONDS = 60;
/** The loading screen after both picks are in, which reveals them. It lasts at least this long... */
export const FINALIZE_SECONDS = 5;
/** ...and up to this much longer for a player whose page is still loading. Then the match starts without them. */
export const LOAD_SECONDS = 30;

export interface SelectSeat {
  id: string;
  team: Team;
  /** The champion hovered or locked; null until the player clicks one. */
  champ: string | null;
  locked: boolean;
  summoners: Record<SummonerSlot, SummonerId>;
  bot: boolean;
  /** How much of the match their page has loaded, in percent; null if it never said, and then nobody waits for it. */
  loaded: number | null;
}

export interface SelectTiming {
  selectSeconds?: number;
  finalizeSeconds?: number;
  loadSeconds?: number;
}

/** Any champion you can pick, except `not`: each press of Random should change something. */
export function randomChampion(not: string | null = null, random: () => number = Math.random): string {
  const pool = PLAYABLE.filter((c) => c.id !== not);
  return pool[Math.floor(random() * pool.length) % pool.length].id;
}

const isPlayable = (id: unknown): id is string => PLAYABLE.some((c) => c.id === id);

/**
 * The champion select of one match, apart from any transport: waiting for the second player,
 * the pick timer, the loading screen, then done. The server runs one per room; offline
 * practice runs one in the browser.
 */
export class ChampSelect {
  phase: SelectState['phase'] = 'waiting';
  /** Seconds left in the current phase (pick or loading). */
  remaining = 0;
  /** Seconds the loading screen has gone on for longer than it had to. */
  private overtime = 0;
  readonly seats: SelectSeat[] = [];
  private readonly selectSeconds: number;
  private readonly finalizeSeconds: number;
  private readonly loadSeconds: number;

  constructor(
    timing: SelectTiming = {},
    private readonly random: () => number = Math.random,
  ) {
    this.selectSeconds = timing.selectSeconds ?? SELECT_SECONDS;
    this.finalizeSeconds = timing.finalizeSeconds ?? FINALIZE_SECONDS;
    this.loadSeconds = timing.loadSeconds ?? LOAD_SECONDS;
  }

  /** A bot comes in with its champion already locked. */
  add(id: string, team: Team, summoners: Record<SummonerSlot, SummonerId> = DEFAULT_SUMMONERS, botChamp?: string): void {
    this.seats.push({ id, team, champ: botChamp ?? null, locked: !!botChamp, summoners: { ...summoners }, bot: !!botChamp, loaded: botChamp ? 100 : null });
    if (this.phase === 'waiting' && this.seats.length >= 2) {
      this.phase = 'select';
      this.remaining = this.selectSeconds;
    }
  }

  /** Someone left before the fight: back to waiting, with the other's lock undone. */
  remove(id: string): void {
    const i = this.seats.findIndex((s) => s.id === id);
    if (i < 0 || this.phase === 'done') return;
    this.seats.splice(i, 1);
    this.phase = 'waiting';
    this.remaining = 0;
    for (const s of this.seats) if (!s.bot) s.locked = false;
  }

  /**
   * Hover, lock or change spells. Champions are fixed once locked; spells until the loading
   * screen. In practice the player also picks the bot's champion, until the loading screen.
   */
  pick(id: string, msg: PickMessage): void {
    const seat = this.seats.find((s) => s.id === id);
    if (!seat || seat.bot || (this.phase !== 'select' && this.phase !== 'waiting')) return;
    const bot = this.seats.find((s) => s.bot);
    if (bot && isPlayable(msg.botChamp)) bot.champ = msg.botChamp;
    if (msg.summoners) seat.summoners = { ...msg.summoners };
    if (seat.locked || this.phase !== 'select') return;
    if (isPlayable(msg.champ)) seat.champ = msg.champ;
    if (msg.lock && seat.champ) seat.locked = true;
    if (this.seats.every((s) => s.locked)) this.finalize();
  }

  /** A player's page says how much it has loaded. */
  setLoaded(id: string, percent: number): void {
    const seat = this.seats.find((s) => s.id === id);
    if (seat && !seat.bot) seat.loaded = percent;
  }

  /** Their page is gone for the moment, or starts over: what it had loaded no longer counts. */
  unload(id: string): void {
    const seat = this.seats.find((s) => s.id === id);
    if (seat && !seat.bot && seat.loaded !== null) seat.loaded = 0;
  }

  /** Advances the timers; true on the update the match should start. */
  update(dt: number): boolean {
    if (this.phase === 'select') {
      this.remaining -= dt;
      if (this.remaining <= 0) this.finalize();
    } else if (this.phase === 'final') {
      this.overtime += Math.max(0, dt - this.remaining);
      this.remaining = Math.max(0, this.remaining - dt);
      const loaded = this.seats.every((s) => s.loaded === null || s.loaded >= 100);
      if (this.remaining <= 0 && (loaded || this.overtime >= this.loadSeconds)) {
        this.phase = 'done';
        return true;
      }
    }
    return false;
  }

  /** Time's up or everyone locked: the hovered champion locks in, or a random one if none. */
  private finalize(): void {
    for (const s of this.seats) {
      if (!s.champ) s.champ = randomChampion(null, this.random);
      s.locked = true;
    }
    this.phase = 'final';
    this.remaining = this.finalizeSeconds;
    this.overtime = 0;
  }

  /** What one player sees: their own seat in full, the enemy's champion only once revealed. */
  stateFor(id: string): SelectState {
    const reveal = this.phase === 'final' || this.phase === 'done';
    // A bot hides nothing: in practice you choose what it plays.
    const view = (s: SelectSeat, own: boolean): SeatView => ({
      team: s.team,
      champ: own || reveal || s.bot ? s.champ : null,
      locked: s.locked,
      summoners: own || reveal || s.bot ? s.summoners : null,
      bot: s.bot,
      loaded: s.loaded,
    });
    const me = this.seats.find((s) => s.id === id);
    const enemy = this.seats.find((s) => s.id !== id);
    return {
      phase: this.phase,
      remaining: Math.max(0, this.remaining),
      total: this.phase === 'final' ? this.finalizeSeconds : this.selectSeconds,
      you: me ? view(me, true) : null,
      enemy: enemy ? view(enemy, false) : null,
    };
  }
}
