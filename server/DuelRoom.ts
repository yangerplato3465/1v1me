import { Room, type Client } from '@colyseus/core';
import { Authority, type HoldTiming } from '../src/net/authority';
import type { SelectTiming } from '../src/net/champSelect';
import { MSG, parseStartLevel, parseSummoners, type JoinOptions } from '../src/net/protocol';
import { TICK_RATE } from '../src/sim/defs';

/** Codes of the code rooms that are open right now, so no two share one. */
const codesInUse = new Set<string>();

/** A free 4-digit room code (1000-9999). */
export function newRoomCode(random: () => number = Math.random): string {
  for (let i = 0; i < 1000; i++) {
    const code = String(1000 + Math.floor(random() * 9000));
    if (!codesInUse.has(code)) return code;
  }
  throw new Error('No free room codes');
}

/** One 1v1 match: Colyseus transport around an Authority, which owns the only real World. */
export class DuelRoom extends Room {
  maxClients = 2;
  /** Hold-right-click repeats moves at 10/s; anything far above that is abuse. */
  maxMessagesPerSecond = 60;

  /** Champion select timing; tests shorten it. */
  static timing: SelectTiming = {};
  /** How long seats are kept for players who lost the connection; tests shorten it. */
  static hold: Partial<HoldTiming> = {};

  private readonly match = new Authority({ champSelect: { ...DuelRoom.timing }, hold: DuelRoom.hold });
  /** Seats being kept, and how to give each up. */
  private readonly held = new Map<string, () => void>();
  private practice = false;
  private code: string | null = null;

  onCreate(options: JoinOptions = {}): void {
    // Against the bot or a friend, whoever creates the room chooses. Matchmaking starts at level 1, whatever a client asks for.
    if (options.practice || options.privateRoom) this.match.startLevel = parseStartLevel(options.startLevel);
    if (options.practice) {
      this.practice = true;
      this.maxClients = 1;
      void this.setPrivate(true);
    } else if (options.privateRoom) {
      // The code is the room id, so a friend joins with joinById(code). Private rooms stay out of matchmaking.
      this.match.codeRoom = true;
      this.code = newRoomCode();
      codesInUse.add(this.code);
      this.roomId = this.code;
      void this.setPrivate(true);
    }
    this.onMessage(MSG.command, (client, raw) => this.match.receive(client.sessionId, raw));
    this.onMessage(MSG.pick, (client, raw) => this.match.pick(client.sessionId, raw));
    this.onMessage(MSG.touch, (client, raw) => this.match.setTouch(client.sessionId, raw === true));
    this.onMessage(MSG.loaded, (client, raw) => this.match.setLoaded(client.sessionId, raw));
    // From a page newer than this server, right after an update. Without this Colyseus throws the player out.
    this.onMessage('*', () => {});
    this.onMessage(MSG.rejoin, (client) => {
      const welcome = this.match.rejoin(client.sessionId);
      if (welcome) client.send(MSG.welcome, welcome);
    });
    this.setFixedTimestep((ctx) => {
      const shared = this.match.step(ctx.dt);
      for (const seatId of this.match.overdue) this.held.get(seatId)?.();
      // Welcomes go out on the tick the champions spawn; snapshots start on the next.
      for (const [seatId, welcome] of this.match.drainWelcomes()) this.clients.getById(seatId)?.send(MSG.welcome, welcome);
      for (const client of this.clients) {
        if (shared) client.send(MSG.snapshot, this.match.snapshotFor(client.sessionId, shared));
        else {
          const state = this.match.selectStateFor(client.sessionId);
          if (state) client.send(MSG.select, state);
        }
      }
    }, TICK_RATE);
  }

  onJoin(client: Client, options: JoinOptions = {}): void {
    const champ = typeof options.champ === 'string' ? options.champ : undefined;
    this.match.enter(client.sessionId, this.practice, parseSummoners(options.summoners), champ);
    this.match.setTouch(client.sessionId, options.touch === true);
    // Once two are in champion select nobody else gets in, even if one leaves mid-match.
    if (this.match.seatCount >= this.maxClients) void this.lock();
  }

  /** The connection is gone, but nobody said goodbye: a phone changed networks, or its page was put to sleep or reloaded. */
  onDrop(client: Client): void {
    if (!this.match.drop(client.sessionId)) return; // onLeave comes next
    const back = this.allowReconnection(client, 'manual');
    // Given up: onLeave comes next.
    back.catch(() => {});
    this.held.set(client.sessionId, () => {
      this.held.delete(client.sessionId);
      back.reject(new Error('Gone too long'));
    });
  }

  onReconnect(client: Client): void {
    this.held.delete(client.sessionId);
    this.match.back(client.sessionId);
  }

  onLeave(client: Client): void {
    this.match.leave(client.sessionId);
    // Left during champion select: the room opens again for someone else.
    if (this.match.selecting && !this.practice) void this.unlock();
  }

  onDispose(): void {
    if (this.code) codesInUse.delete(this.code);
  }
}
