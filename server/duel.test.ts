import { Client, type Room } from '@colyseus/sdk';
import { Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MSG, ROOM_NAME, type SelectState, type Snapshot, type Welcome } from '../src/net/protocol';
import type { SimEvent } from '../src/sim/world';
import { OnlineSession } from '../src/client/online';
import { CHAMPIONS, PLAYABLE } from '../src/sim/defs';
import { DuelRoom, newRoomCode } from './DuelRoom';
import { createServer } from './app';

const PORT = 2599;
const write = Socket.prototype.write;
// A short pick and no loading screen, so matches start quickly.
DuelRoom.timing = { selectSeconds: 1, finalizeSeconds: 0 };
const server = createServer();
const selects = new Map<Room, SelectState[]>();

interface Player {
  room: Room;
  welcome: Promise<Welcome>;
  latest: () => Snapshot | null;
}

/** Follows a room's snapshots; locks in `champ` at once unless it is null. */
function track(room: Room, champ: string | null = 'wayfinder'): Player {
  let latest: Snapshot | null = null;
  room.onMessage(MSG.snapshot, (s: Snapshot) => (latest = s));
  room.onMessage(MSG.select, (state: SelectState) => (selects.get(room)?.push(state)));
  selects.set(room, []);
  if (champ) room.send(MSG.pick, { champ, lock: true });
  const welcome = new Promise<Welcome>((resolve) => room.onMessage(MSG.welcome, resolve));
  return { room, welcome, latest: () => latest };
}

async function until<T>(read: () => T | null | undefined | false | Promise<T | null | undefined | false>, timeoutMs = 3000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const client = () => new Client(`http://localhost:${PORT}`);
const unitIn = (s: Snapshot | null, id: number) => s?.units.find((u) => u.id === id);
/** The champions a snapshot tells of, the enemy's too while it is out of sight; the other units are turrets and minions. */
const champions = (s: Snapshot | null) => (s ? [...s.units.filter((u) => u.champ in CHAMPIONS), ...(s.missing ?? [])] : []);

beforeAll(async () => {
  await server.listen(PORT);
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('DuelRoom', () => {
  it('pairs two players on opposite teams and only moves your own champion', async () => {
    const a = track(await client().joinOrCreate(ROOM_NAME, {}));
    const b = track(await client().joinOrCreate(ROOM_NAME, {}));
    expect(b.room.roomId).toBe(a.room.roomId);

    const [wa, wb] = await Promise.all([a.welcome, b.welcome]);
    const s = await until(() => (champions(a.latest()).length === 2 ? a.latest() : null));
    expect(new Set(champions(s).map((u) => u.team))).toEqual(new Set(['blue', 'red']));
    expect(s.units.filter((u) => u.champ === 'turret-outer')).toHaveLength(2);

    // Each is at its own end of the lane, out of the other's sight.
    expect(unitIn(s, wb.unitId)).toBeUndefined();
    expect(s.missing!.map((m) => m.id)).toEqual([wb.unitId]);

    const startA = unitIn(s, wa.unitId)!.pos;
    const startB = unitIn(await until(b.latest), wb.unitId)!.pos;
    // The forged unitId must be ignored: commands always drive the sender's own unit.
    a.room.send(MSG.command, { seq: 0, cmd: { type: 'move', target: { x: startA.x, y: startA.y - 300 }, unitId: wb.unitId } });

    await until(() => unitIn(a.latest(), wa.unitId)!.pos.y < startA.y - 50);
    expect(unitIn(b.latest(), wb.unitId)!.pos).toEqual(startB);

    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('spawns the champion locked in champion select', async () => {
    const picked = track(await client().create(ROOM_NAME, { practice: true }), 'exiledblade');
    const { unitId } = await picked.welcome;
    expect(unitIn(await until(picked.latest), unitId)!.champ).toBe('exiledblade');
    await picked.room.leave();
  });

  it('blind pick: hides the enemy until both lock, ignores unpickable champions, and picks at random when time runs out', async () => {
    const a = track(await client().joinOrCreate(ROOM_NAME, {}), null);
    const b = track(await client().joinOrCreate(ROOM_NAME, {}), null);
    // Shadeblade is not in champion select: hovering or locking it does nothing.
    a.room.send(MSG.pick, { champ: 'shadeblade', lock: true });
    b.room.send(MSG.pick, { champ: 'exiledblade' });
    const picking = await until(() => [...selects.get(a.room)!].reverse().find((s) => s.phase === 'select' && s.enemy));
    expect(picking.total).toBe(1);
    expect(picking.you!.champ).toBeNull();
    expect(picking.enemy!.champ).toBeNull(); // b hovers, but a can't see it

    const [wa, wb] = await Promise.all([a.welcome, b.welcome]);
    const s = await until(() => (champions(a.latest()).length === 2 ? a.latest() : null));
    // b's hover locked in; a hovered nothing, so got a random champion.
    expect(champions(s).find((u) => u.id === wb.unitId)!.champ).toBe('exiledblade');
    expect(PLAYABLE.map((c) => c.id)).toContain(unitIn(s, wa.unitId)!.champ);
    expect(selects.get(a.room)!.some((st) => st.phase === 'final' && st.enemy?.champ === 'exiledblade')).toBe(true);
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('sends snapshots compressed, small enough for one packet each', async () => {
    const sizes: number[] = [];
    const deflated = vi.spyOn(Socket.prototype, 'write').mockImplementation(function (this: Socket, ...args: unknown[]) {
      const data = args[0];
      if (this.localPort === PORT && data instanceof Uint8Array) sizes.push(data.length);
      return (write as (...a: unknown[]) => boolean).apply(this, args);
    });
    try {
      const a = track(await client().create(ROOM_NAME, { practice: true }));
      await until(a.latest);
      sizes.length = 0;
      const from = a.latest()!.tick;
      await until(() => a.latest()!.tick > from + 20);
      expect(sizes.length).toBeGreaterThan(15);
      expect(Math.max(...sizes)).toBeLessThan(1200);
      expect(JSON.stringify(a.latest()).length).toBeGreaterThan(1500); // what it would have been, roughly
      await a.room.leave();
    } finally {
      deflated.mockRestore();
    }
  });

  it('drops malformed commands', async () => {
    const a = track(await client().create(ROOM_NAME, { practice: true }));
    const { unitId } = await a.welcome;
    const start = unitIn(await until(a.latest), unitId)!.pos;
    a.room.send(MSG.command, { seq: 0, cmd: { type: 'move', target: { x: 'nope', y: 1 } } });
    a.room.send(MSG.command, { seq: 1, cmd: { type: 'cast', slot: 'Z', target: { x: 0, y: 0 } } });
    a.room.send(MSG.command, { cmd: { type: 'move', target: { x: 0, y: 0 } } });
    a.room.send(MSG.command, 'garbage');
    await new Promise((r) => setTimeout(r, 200));
    expect(unitIn(a.latest(), unitId)!.pos).toEqual(start);
    // Malformed commands are dropped, but valid seqs are still acknowledged.
    expect(a.latest()!.you?.ack).toBe(1);
    await a.room.leave();
  });

  it('plays the practice bot as the champion you chose for it', async () => {
    const room = await client().create(ROOM_NAME, { practice: true });
    const solo = track(room, null);
    room.send(MSG.pick, { botChamp: 'ascendant' });
    room.send(MSG.pick, { champ: 'exiledblade', lock: true });
    const { unitId } = await solo.welcome;
    const s = await until(() => (champions(solo.latest()).length === 2 ? solo.latest() : null));
    expect(unitIn(s, unitId)!.champ).toBe('exiledblade');
    expect(champions(s).find((u) => u.id !== unitId)!.champ).toBe('ascendant');
    await room.leave();
  });

  it('runs a server-side bot in practice rooms and keeps them out of matchmaking', async () => {
    const solo = track(await client().create(ROOM_NAME, { practice: true }));
    const { unitId } = await solo.welcome;
    const s = await until(() => (champions(solo.latest()).length === 2 ? solo.latest() : null));
    expect(champions(s).some((u) => u.id !== unitId)).toBe(true);

    const other = await client().joinOrCreate(ROOM_NAME, {});
    expect(other.roomId).not.toBe(solo.room.roomId);
    await Promise.all([solo.room.leave(), other.leave()]);
  });

  it('the browser session mirrors snapshots and interpolates your champion', async () => {
    const session = await OnlineSession.connect(`http://localhost:${PORT}`, { mode: 'practice' });
    const frame = async () => {
      session.update(1 / 60);
      await new Promise((r) => setTimeout(r, 16));
    };
    const me = () => session.view.units.get(session.playerId);
    await until(async () => {
      await frame();
      return session.missing.length === 1 && me();
    });
    for (let i = 0; i < 10; i++) await frame();
    const start = session.renderPos(me()!);

    session.send({ type: 'move', target: { x: start.x, y: start.y - 400 } });
    const ys: number[] = [];
    for (let i = 0; i < 40; i++) {
      await frame();
      ys.push(session.renderPos(me()!).y);
    }
    expect(ys.at(-1)!).toBeLessThan(start.y - 100);
    // Interpolated: each frame moves a little, never a whole tick's worth backwards.
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThanOrEqual(ys[i - 1] + 1e-6);
    expect(session.status()).toContain('online practice');
    await session.leave();
  });

  it('predicts your own champion through a real laggy connection', async () => {
    server.simulateLatency(200);
    try {
      const session = await OnlineSession.connect(`http://localhost:${PORT}`, { mode: 'practice' });
      const frame = async () => {
        session.update(1 / 60);
        await new Promise((r) => setTimeout(r, 16));
      };
      const me = () => session.view.units.get(session.playerId);
      await until(async () => {
        await frame();
        return me();
      });
      for (let i = 0; i < 60; i++) await frame(); // let a calibration ping round-trip
      expect(session.status()).toMatch(/round trip ~\d+ ms/);

      const start = session.renderPos(me()!);
      session.send({ type: 'move', target: { x: start.x, y: start.y - 400 } });
      for (let i = 0; i < 3; i++) await frame();
      // ~50 ms in: far less than the 200 ms round trip, yet the champion is already moving.
      expect(session.renderPos(me()!).y).toBeLessThan(start.y - 5);
      await session.leave();
    } finally {
      server.simulateLatency(0);
    }
  });
});

describe('leaving', () => {
  it('forfeits the match to the player who stayed, and nobody new can join it', async () => {
    const a = track(await client().joinOrCreate(ROOM_NAME, {}));
    const b = track(await client().joinOrCreate(ROOM_NAME, {}));
    expect(b.room.roomId).toBe(a.room.roomId);
    const { unitId } = await a.welcome;
    const myTeam = unitIn(await until(() => (champions(a.latest()).length === 2 ? a.latest() : null)), unitId)!.team;

    let over: SimEvent | undefined;
    a.room.onMessage(MSG.snapshot, (s: Snapshot) => (over ??= s.events.find((e) => e.type === 'gameOver')));
    await b.room.leave();
    expect(await until(() => over)).toEqual({ type: 'gameOver', winner: myTeam, reason: 'forfeit' });

    // The room is half empty again, but matchmaking must not refill it mid-match.
    const stranger = await client().joinOrCreate(ROOM_NAME, {});
    expect(stranger.roomId).not.toBe(a.room.roomId);
    await expect(client().joinById(a.room.roomId, {})).rejects.toThrow();
    await Promise.all([a.room.leave(), stranger.leave()]);
  });
});

describe('room codes', () => {
  it('"Create a room" gets a 4-digit code; a friend joins with it and the match starts', async () => {
    const host = track(await client().create(ROOM_NAME, { privateRoom: true }));
    const code = host.room.roomId;
    expect(code).toMatch(/^[1-9]\d{3}$/);

    // Matchmaking never puts a stranger in it.
    const stranger = await client().joinOrCreate(ROOM_NAME, {});
    expect(stranger.roomId).not.toBe(code);
    await stranger.leave();

    const friend = track(await client().joinById(code, {}));
    expect(friend.room.roomId).toBe(code);
    const s = await until(() => (champions(host.latest()).length === 2 ? host.latest() : null));
    expect(new Set(champions(s).map((u) => u.team))).toEqual(new Set(['blue', 'red']));

    // Two is a match: a third player can't get in, and a wrong code finds nothing.
    await expect(client().joinById(code, {})).rejects.toThrow();
    await expect(client().joinById(code === '9999' ? '9998' : '9999', {})).rejects.toThrow();
    await Promise.all([host.room.leave(), friend.room.leave()]);
  });

  it('online sessions wait in champion select for the friend, then start together', async () => {
    const host = await OnlineSession.join(`http://localhost:${PORT}`, { mode: 'create' });
    expect(host.roomCode).toMatch(/^[1-9]\d{3}$/);
    expect((await until(() => host.selectState)).phase).toBe('waiting');
    host.pick({ champ: 'exiledblade', lock: true }); // too early: nobody to fight yet

    const friend = await OnlineSession.join(`http://localhost:${PORT}`, { mode: 'join', code: host.roomCode! });
    expect(friend.roomCode).toBe(host.roomCode);
    await until(() => host.selectState?.phase === 'select');
    host.pick({ champ: 'exiledblade', lock: true });
    friend.pick({ champ: 'wayfinder', lock: true });
    await Promise.all([host.ready, friend.ready]);
    await until(() => {
      host.update(1 / 60);
      return host.view.units.get(host.playerId);
    });
    expect(host.view.units.get(host.playerId)!.def.id).toBe('exiledblade');
    expect(host.banner()).toBeNull();
    await Promise.all([host.leave(), friend.leave()]);
  });

  it('starts both champions at the level the room was created with, which the friend sees too', async () => {
    for (const startLevel of [3, 6] as const) {
      const host = track(await client().create(ROOM_NAME, { privateRoom: true, startLevel }));
      // What the friend asks for changes nothing: the creator chose.
      const friend = track(await client().joinById(host.room.roomId, { startLevel: 1 }));
      const s = await until(() => (champions(host.latest()).length === 2 ? host.latest() : null));
      expect(champions(s).map((u) => u.level)).toEqual([startLevel, startLevel]);
      for (const player of [host, friend]) {
        const mine = unitIn(await until(player.latest), (await player.welcome).unitId);
        expect(mine).toMatchObject({ level: startLevel, skillPoints: startLevel, ranks: { Q: 0, W: 0, E: 0, R: 0 } });
      }
      expect(selects.get(friend.room)!.every((state) => state.startLevel === startLevel)).toBe(true);
      expect(selects.get(friend.room)!.length).toBeGreaterThan(0);
      await Promise.all([host.room.leave(), friend.room.leave()]);
    }
  });

  it('starts you and the practice bot at the level you chose', async () => {
    for (const startLevel of [3, 6] as const) {
      const solo = track(await client().create(ROOM_NAME, { practice: true, startLevel }));
      const s = await until(() => (champions(solo.latest()).length === 2 ? solo.latest() : null));
      expect(champions(s).map((u) => u.level)).toEqual([startLevel, startLevel]);
      expect(unitIn(s, (await solo.welcome).unitId)).toMatchObject({ skillPoints: startLevel, ranks: { Q: 0, W: 0, E: 0, R: 0 } });
      await solo.room.leave();
    }
  });

  it('starts at level 1 everywhere else: found duels, and bot matches and rooms asking for no level or an odd one', async () => {
    const found = [await client().joinOrCreate(ROOM_NAME, { startLevel: 6 }), await client().joinOrCreate(ROOM_NAME, { startLevel: 3 })];
    expect(found[0].roomId).toBe(found[1].roomId);
    const practice = await client().create(ROOM_NAME, { practice: true });
    const oddPractice = await client().create(ROOM_NAME, { practice: true, startLevel: 18 });
    const odd = await client().create(ROOM_NAME, { privateRoom: true, startLevel: 18 });
    const oddFriend = await client().joinById(odd.roomId, {});
    for (const rooms of [found, [practice], [oddPractice], [odd, oddFriend]]) {
      const players = rooms.map((room) => track(room));
      const s = await until(() => (champions(players[0].latest()).length === 2 ? players[0].latest() : null));
      expect(champions(s).map((u) => u.level)).toEqual([1, 1]);
      await Promise.all(rooms.map((room) => room.leave()));
    }
  });

  it('never hands out a code that is in use, and frees it when the room closes', async () => {
    const room = await client().create(ROOM_NAME, { privateRoom: true });
    const taken = room.roomId;
    const other = taken === '9999' ? '1000' : '9999';
    const roll = (code: string) => (Number(code) - 1000 + 0.5) / 9000;
    // A random source that lands on the taken code first, then on another.
    const rolls = () => {
      const values = [roll(taken), roll(other)];
      return () => values.shift() ?? roll(other);
    };
    expect(newRoomCode(rolls())).toBe(other);
    await room.leave();
    await until(() => newRoomCode(rolls()) === taken);
  });
});
