import { matchMaker } from '@colyseus/core';
import { Client, type Room } from '@colyseus/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OnlineSession } from '../src/client/online';
import { ROOM_NAME } from '../src/net/protocol';
import { DuelRoom } from './DuelRoom';
import { createServer } from './app';

// Not duel.test.ts's port: the two run at the same time.
const PORT = 2598;
DuelRoom.timing = { selectSeconds: 1, finalizeSeconds: 0 };
DuelRoom.hold = { match: 1.2, host: 4 };
const server = createServer();
const client = () => new Client(`http://localhost:${PORT}`);

async function until<T>(read: () => T | null | undefined | false | Promise<T | null | undefined | false>, timeoutMs = 3000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 20));
  }
}

beforeAll(async () => {
  await server.listen(PORT);
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('losing the connection', () => {
  const url = `http://localhost:${PORT}`;
  const roomOf = (session: OnlineSession) => (session as unknown as { room: Room }).room;
  /** Cuts a player off, as a phone changing networks does: nobody says goodbye. */
  const cut = (room: Room) => {
    const client = matchMaker.getLocalRoomById(room.roomId).clients.getById(room.sessionId)!;
    (client.ref as unknown as { terminate(): void }).terminate();
  };
  /** Two online sessions in a match; `frame` runs both pages for a moment and returns what happened on the first. */
  const duel = async (mode: 'duel' | 'create' = 'create') => {
    const host = await OnlineSession.join(url, { mode, touch: true });
    const friend = await OnlineSession.join(url, host.roomCode ? { mode: 'join', code: host.roomCode } : { mode });
    await until(() => host.selectState?.phase === 'select' && friend.selectState?.phase === 'select');
    for (const s of [host, friend]) s.pick({ champ: 'wayfinder', lock: true });
    await Promise.all([host.ready, friend.ready]);
    await until(() => host.view.units.has(host.playerId) && friend.view.units.has(friend.playerId));
    return { host, friend };
  };
  const posOf = (s: OnlineSession) => ({ ...s.view.units.get(s.playerId)!.pos });

  it('keeps your seat: back in time, you play on, and the other player was told', async () => {
    const { host, friend } = await duel();
    const from = posOf(friend);
    cut(roomOf(friend));
    await until(() => host.banner()?.includes('lost the connection'));
    await until(() => friend.status() === 'Reconnecting…');
    await until(() => !host.banner() && friend.banner() === null);
    friend.send({ type: 'move', target: { x: from.x, y: from.y + 400 } });
    await until(() => Math.abs(posOf(friend).y - from.y) > 50);
    // It went on for them as well: the server has it too.
    await until(() => (friend as unknown as { predictor: { pending: unknown[] } }).predictor.pending.length === 0);
    expect(host.lost || friend.lost).toBe(false);
    await Promise.all([host.leave(), friend.leave()]);
  });

  it('notices a connection that is dead without anyone having said so', async () => {
    const { host, friend } = await duel();
    const { ws } = roomOf(friend).connection.transport as unknown as { ws: WebSocket };
    ws.onmessage = null;
    await until(() => friend.status() === 'Reconnecting…', 7000);
    await until(() => friend.banner() === null && host.banner() === null);
    await Promise.all([host.leave(), friend.leave()]);
  }, 12000);

  it('takes a reloaded page back into the match, with its commands counting from 0 again', async () => {
    const { host, friend } = await duel();
    for (let i = 0; i < 5; i++) friend.send({ type: 'move', target: posOf(friend) });
    const room = roomOf(friend);
    await until(() => room.reconnectionToken);
    const seat = { token: room.reconnectionToken, practice: false, code: host.roomCode };
    room.reconnection.enabled = false; // the old page is gone, and tries nothing
    cut(room);
    const again = await OnlineSession.rejoin(url, seat);
    expect(again.started).toBe(true);
    expect(again.playerId).toBe(friend.playerId);
    await until(() => again.view.units.has(again.playerId));
    const from = posOf(again);
    again.send({ type: 'move', target: { x: from.x, y: from.y + 400 } });
    await until(() => {
      again.update(1 / 60);
      return Math.abs(posOf(again).y - from.y) > 50;
    });
    await until(() => (again as unknown as { predictor: { pending: unknown[] } }).predictor.pending.length === 0);
    await Promise.all([host.leave(), again.leave()]);
  });

  it('counts as leaving after a while', async () => {
    const { host, friend } = await duel('duel');
    const team = host.view.units.get(host.playerId)!.team;
    roomOf(friend).reconnection.enabled = false;
    cut(roomOf(friend));
    await until(() => host.banner()?.includes('lost the connection'));
    expect(await until(() => host.update(1 / 30).find((e) => e.type === 'gameOver'))).toMatchObject({ winner: team, reason: 'forfeit' });
    expect(host.banner()).toBeNull();
    expect(friend.lost).toBe(true);
    await host.leave();
  });

  it('tells you how the match ended if that was while you were away', async () => {
    const { host, friend } = await duel();
    const serverRoom = matchMaker.getLocalRoomById(host.roomCode!) as unknown as { match: { world: { concede(team: string): void } } };
    const team = friend.view.units.get(friend.playerId)!.team;
    cut(roomOf(friend));
    await until(() => friend.banner()?.startsWith('Connection lost'));
    serverRoom.match.world.concede(team === 'blue' ? 'red' : 'blue');
    const over = await until(() => friend.update(1 / 30).find((e) => e.type === 'gameOver'), 5000);
    expect(over).toMatchObject({ winner: team, reason: 'forfeit' });
    await Promise.all([host.leave(), friend.leave()]);
  });

  it('waits longer for whoever made a room while they are alone in it, and lets the friend in meanwhile', async () => {
    const host = await OnlineSession.join(url, { mode: 'create' });
    await until(() => host.selectState?.phase === 'waiting');
    const room = roomOf(host);
    const seat = { token: room.reconnectionToken, practice: false, code: host.roomCode };
    room.reconnection.enabled = false;
    cut(room);
    await new Promise((r) => setTimeout(r, 1600)); // longer than a match would wait
    const friend = await OnlineSession.join(url, { mode: 'join', code: host.roomCode! });
    await until(() => friend.selectState?.enemy?.away);
    await expect(client().joinById(host.roomCode!, {})).rejects.toThrow();
    const again = await OnlineSession.rejoin(url, seat);
    expect(again.started).toBe(false);
    await until(() => friend.selectState?.enemy?.away === false);
    expect(again.selectState?.phase).toBe('select');
    await Promise.all([again.leave(), friend.leave()]);
  });

  it('matches nobody with a player who dropped out of the queue', async () => {
    const queued = await client().joinOrCreate(ROOM_NAME, {});
    queued.reconnection.enabled = false;
    cut(queued);
    await until(async () => !(await matchMaker.query({ roomId: queued.roomId })).length);
    const next = await client().joinOrCreate(ROOM_NAME, {});
    expect(next.roomId).not.toBe(queued.roomId);
    await next.leave();
  });

  it('has the bot wait for you', async () => {
    const solo = await OnlineSession.connect(url, { mode: 'practice' });
    await until(() => solo.view.units.has(solo.playerId));
    const match = (matchMaker.getLocalRoomById(roomOf(solo).roomId) as unknown as { match: { tick: number } }).match;
    roomOf(solo).reconnection.minDelay = 500;
    cut(roomOf(solo));
    await until(() => solo.status() === 'Reconnecting…');
    const stopped = match.tick;
    await new Promise((r) => setTimeout(r, 300));
    expect(match.tick - stopped).toBeLessThanOrEqual(1);
    await until(() => match.tick > stopped + 5);
    await solo.leave();
  });

  /** Two online sessions on the loading screen; `said` is what their pages have loaded. */
  const loading = async (...said: [number, number]) => {
    const host = await OnlineSession.join(url, { mode: 'create' });
    const friend = await OnlineSession.join(url, { mode: 'join', code: host.roomCode! });
    const started = { host: false, friend: false };
    host.ready.then(() => (started.host = true), () => {});
    friend.ready.then(() => (started.friend = true), () => {});
    await until(() => host.selectState?.phase === 'select' && friend.selectState?.phase === 'select');
    [host, friend].forEach((s, i) => {
      s.loaded(said[i]);
      s.pick({ champ: 'wayfinder', lock: true });
    });
    await until(() => host.selectState?.phase === 'final' && friend.selectState?.phase === 'final');
    return { host, friend, started };
  };

  it('starts the match only once both pages have loaded it', async () => {
    const { host, friend, started } = await loading(100, 40);
    await until(() => host.selectState?.enemy?.loaded === 40 && friend.selectState?.enemy?.loaded === 100);
    await new Promise((r) => setTimeout(r, 300));
    expect(started).toEqual({ host: false, friend: false });
    friend.loaded(100);
    await until(() => started.host && started.friend);
    await Promise.all([host.leave(), friend.leave()]);
  });

  it('waits for a player who is cut off while loading, and for one who reloads the page', async () => {
    const { host, friend, started } = await loading(100, 50);
    cut(roomOf(host));
    await until(() => friend.selectState?.enemy?.away);
    // Back by itself, and says again what it has loaded.
    await until(() => friend.selectState?.enemy?.away === false && friend.selectState.enemy.loaded === 100);
    const room = roomOf(friend);
    const seat = { token: room.reconnectionToken, practice: false, code: host.roomCode };
    room.reconnection.enabled = false;
    cut(room);
    const again = await OnlineSession.rejoin(url, seat);
    expect(again.started).toBe(false);
    expect(again.selectState?.phase).toBe('final');
    expect(started.host).toBe(false);
    again.loaded(100);
    await Promise.all([again.ready, host.ready]);
    await Promise.all([host.leave(), again.leave()]);
  });

  it('goes back to waiting for someone when the other player leaves while loading', async () => {
    const { host, friend, started } = await loading(100, 0);
    await friend.leave();
    await until(() => host.selectState?.phase === 'waiting');
    const next = await OnlineSession.join(url, { mode: 'join', code: host.roomCode! });
    await until(() => host.selectState?.phase === 'select');
    expect(started.host).toBe(false);
    await Promise.all([host.leave(), next.leave()]);
  });

  it('does not throw out a page newer than the server', async () => {
    const { host, friend } = await duel();
    roomOf(friend).send('from a later version', { n: 1 });
    const from = posOf(friend);
    friend.send({ type: 'move', target: { x: from.x, y: from.y + 400 } });
    await until(() => Math.abs(posOf(friend).y - from.y) > 50);
    expect(friend.status()).not.toBe('Reconnecting…');
    expect(host.banner()).toBeNull();
    await Promise.all([host.leave(), friend.leave()]);
  });

  it('shows each player whether the other plays by touch', async () => {
    const { host, friend } = await duel();
    expect(friend.byTouch(host.playerId)).toBe(true);
    expect(host.byTouch(friend.playerId)).toBe(false);
    friend.setTouch(true);
    await until(() => host.byTouch(friend.playerId));
    await Promise.all([host.leave(), friend.leave()]);
  });
});
