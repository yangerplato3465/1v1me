import type { PickMessage, SelectState } from '../net/protocol';
import type { LastSeen } from '../sim/knowledge';
import type { Vec } from '../sim/math';
import type { GameView, PlayerCommand, Projectile, Score, Shadow, SimEvent, Unit } from '../sim/world';

/**
 * Where the game state comes from. Offline it is a local World; online it is a mirror
 * of the server's snapshots. Rendering and input only talk to this interface.
 */
export interface Session {
  readonly view: GameView;
  readonly playerId: number;
  readonly tickRate: number;
  /** Enemy champions out of your sight, as they were when last seen. */
  readonly missing: readonly LastSeen[];
  /** The connection to the match is gone for good. */
  readonly lost?: boolean;
  /** A champion's score, in or out of your sight. */
  score(unitId: number): Readonly<Score>;
  /** Tells the other player whether you are playing by touch. */
  setTouch?(touch: boolean): void;
  /** Whether this champion is being played by touch. */
  byTouch?(unitId: number): boolean;
  send(cmd: PlayerCommand): void;
  /** Advances time by `dt` seconds and returns the events that became visible. */
  update(dt: number): SimEvent[];
  renderPos(u: Unit): Vec;
  projectilePos(p: Projectile): Vec;
  shadowPos(s: Shadow): Vec;
  status(): string;
  /** A big notice over the game, e.g. the room code while waiting for a friend. */
  banner?(): string | null;
}

/** Matchmaking and champion select, before there is a game to play. */
export interface Lobby {
  /** The latest champion select state; null until the first arrives. */
  readonly selectState: SelectState | null;
  /** Called with every new state. */
  onSelect(listener: (state: SelectState) => void): void;
  pick(msg: PickMessage): void;
  /** How much of the match this page has loaded, in percent. The match waits for 100. */
  loaded(percent: number): void;
  /** Called with false when the connection is lost for the moment, and true when it is back. */
  onLink?(listener: (up: boolean) => void): void;
  /** The 4-digit code of a code room, or null. */
  readonly roomCode: string | null;
  /** Champion select is over already: a reloaded page is back in its match. */
  readonly started?: boolean;
  /** Resolves with the game once champion select is over. */
  readonly ready: Promise<Session>;
  leave(): void | Promise<unknown>;
}
