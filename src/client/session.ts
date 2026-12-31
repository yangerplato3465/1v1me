import type { PickMessage, SelectState } from '../net/protocol';
import type { LastSeen } from '../sim/knowledge';
import type { Vec } from '../sim/math';
import type { GameView, PlayerCommand, Projectile, Shadow, SimEvent, Unit } from '../sim/world';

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
  /** The 4-digit code of a code room, or null. */
  readonly roomCode: string | null;
  /** Resolves with the game once champion select is over. */
  readonly ready: Promise<Session>;
  leave(): void;
}
