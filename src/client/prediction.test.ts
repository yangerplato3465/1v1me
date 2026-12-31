import { describe, expect, it } from 'vitest';
import { Authority } from '../net/authority';
import type { CommandMessage, Snapshot } from '../net/protocol';
import { TICK_RATE, type AbilitySlot } from '../sim/defs';
import { dist, type Vec } from '../sim/math';
import type { PlayerCommand } from '../sim/world';
import { Predictor } from './prediction';

const STEP = 1 / TICK_RATE;

/**
 * A server and one predicting client joined by a fake network. Each direction delays
 * messages by `latency(tick)` ticks; JSON round-tripping stands in for serialization.
 */
function harness(latency: (tick: number) => number, champ?: string, lane = false) {
  const server = new Authority({ lane });
  const { unitId } = server.join('me', false, champ);
  const dummy = server.join('dummy');
  if (!lane) {
    // Face each other 1200 apart instead of across the whole lane.
    const me = server.world.units.get(unitId)!;
    const foe = server.world.units.get(dummy.unitId)!;
    foe.spawn = { x: me.spawn.x + 1200, y: me.spawn.y };
    foe.pos = { ...foe.spawn };
  }
  let now = 0;
  const predictor = new Predictor(unitId, TICK_RATE, () => now * STEP * 1000);
  const toServer: { at: number; msg: CommandMessage }[] = [];
  const toClient: { at: number; snap: Snapshot }[] = [];
  const corrections: number[] = [];

  const send = (msg: CommandMessage) => toServer.push({ at: now + latency(now), msg: JSON.parse(JSON.stringify(msg)) });

  /** One tick of wall time: deliveries, a server step, a client frame. */
  const tick = (frozen = false) => {
    now++;
    for (const m of toServer.filter((m) => m.at <= now)) server.receive('me', m.msg);
    toServer.splice(0, toServer.length, ...toServer.filter((m) => m.at > now));
    const snap = server.snapshotFor('me', server.step(STEP)!);
    toClient.push({ at: now + latency(now), snap: JSON.parse(JSON.stringify(snap)) });
    // Deliver in send order, the way a single WebSocket does even when latency varies.
    while (toClient.length && toClient[0].at <= now) {
      predictor.onSnapshot(toClient.shift()!.snap);
      corrections.push(predictor.lastCorrection);
    }
    if (frozen) return;
    predictor.update(STEP);
    // Like OnlineSession: pings go out after the frame's update, the same point commands do.
    if (now % TICK_RATE === 0) send(predictor.calibration());
  };

  return {
    server,
    predictor,
    corrections,
    dummyId: dummy.unitId,
    run: (ticks: number) => {
      for (let i = 0; i < ticks; i++) tick();
    },
    /** The page is stuck or its tab hidden: messages still arrive, but no frame runs. */
    freeze: (ticks: number) => {
      for (let i = 0; i < ticks; i++) tick(true);
    },
    issue: (cmd: PlayerCommand) => send(predictor.issue(cmd)),
    predicted: (): Vec => ({ ...predictor.unit()!.pos }),
    authoritative: (): Vec => ({ ...server.world.units.get(unitId)!.pos }),
  };
}

describe('Predictor', () => {
  it.each([
    ['veiledfist', 'W'],
    ['emberwarden', 'Q'],
  ] as const)('ward hops at once through 6 ticks of latency: %s', (champ, slot) => {
    const h = harness(() => 6, champ);
    h.run(60);
    const from = h.predicted();
    const spot = { x: from.x + 500, y: from.y - 100 };
    h.issue({ type: 'ward', target: spot });
    h.run(2);
    // Placed here before the server has heard of it, and leapt to all the same.
    expect(h.predictor.wards().map((w) => w.pos)).toEqual([spot]);
    expect(h.server.world.units.size).toBe(2);
    h.corrections.length = 0;
    h.issue({ type: 'cast', slot, target: spot });
    h.run(3);
    expect(dist(h.predicted(), from)).toBeGreaterThan(60);
    expect(dist(h.authoritative(), from)).toBe(0);
    h.run(40);
    expect(h.predictor.wards()).toEqual([]); // the server's own is there now
    expect(dist(h.predicted(), spot)).toBeLessThan(1);
    expect(dist(h.authoritative(), spot)).toBeLessThan(1);
    expect(Math.max(...h.corrections)).toBeLessThan(1);
  });

  it('moves your champion on the very next frame, before the server hears about it', () => {
    const h = harness(() => 4);
    h.run(TICK_RATE);
    const start = h.predicted();
    h.issue({ type: 'move', target: { x: start.x, y: start.y - 500 } });
    h.run(1);
    expect(h.predicted().y).toBeLessThan(start.y - 5);
    expect(h.authoritative()).toEqual(start);
  });

  it('agrees with the server exactly on a steady connection, so corrections stay zero', () => {
    const h = harness(() => 4);
    h.run(TICK_RATE * 2); // calibrate the offset first
    const start = h.predicted();
    h.corrections.length = 0;

    // Orb-walk-ish input: attack, step away mid-backswing, re-attack, a few moves.
    h.issue({ type: 'move', target: { x: start.x + 400, y: start.y } });
    h.run(20);
    h.issue({ type: 'attack', targetId: h.dummyId });
    h.run(12);
    h.issue({ type: 'move', target: { x: start.x + 300, y: start.y - 200 } });
    h.run(8);
    h.issue({ type: 'attack', targetId: h.dummyId });
    h.run(4);
    h.issue({ type: 'move', target: { x: start.x, y: start.y + 150 } }); // cancels that windup
    h.run(TICK_RATE * 2);

    expect(Math.max(...h.corrections)).toBeLessThan(1e-6);
    expect(dist(h.predicted(), h.authoritative())).toBeLessThan(1e-6);
  });

  it('shows the real round trip, also after the tab was hidden for a while', () => {
    const h = harness(() => 3);
    h.run(TICK_RATE * 4);
    // There and back, and up to a tick until the server's next step.
    const real = (ticks: number) => {
      expect(h.predictor.roundTrip).toBeGreaterThanOrEqual(2 * ticks * STEP * 1000 - 1);
      expect(h.predictor.roundTrip).toBeLessThanOrEqual((2 * ticks + 1) * STEP * 1000 + 1);
    };
    real(3);
    h.freeze(TICK_RATE * 8);
    h.run(TICK_RATE * 4);
    real(3);

    // And your champion still goes exactly where the server says.
    h.corrections.length = 0;
    const start = h.predicted();
    h.issue({ type: 'move', target: { x: start.x, y: start.y - 300 } });
    h.run(TICK_RATE * 2);
    expect(Math.max(...h.corrections)).toBeLessThan(1e-6);
  });

  it('stays close and converges on a jittery connection', () => {
    const h = harness((t) => 3 + ((t * 7) % 5)); // 3..7 ticks each way
    h.run(TICK_RATE * 2);
    const start = h.predicted();
    for (let i = 0; i < 6; i++) {
      h.issue({ type: 'move', target: { x: start.x + (i % 2 ? -250 : 250), y: start.y + i * 40 } });
      h.run(10);
    }
    h.run(TICK_RATE * 2); // stop and settle

    // A tick of misjudged latency is at most one tick of movement (330/30 = 11 units).
    expect(Math.max(...h.corrections)).toBeLessThan(25);
    expect(dist(h.predicted(), h.authoritative())).toBeLessThan(1e-6);
  });

  it('snaps on respawn instead of sliding across the map', () => {
    const h = harness(() => 4);
    h.run(TICK_RATE);
    const me = h.server.world.units.get(h.predictor.unit()!.id)!;
    h.issue({ type: 'move', target: { x: me.pos.x + 600, y: me.pos.y } });
    h.run(TICK_RATE * 2);
    me.hp = 1;
    h.server.world.issue({ type: 'cast', unitId: h.dummyId, slot: 'Q', target: me.pos });
    h.run(TICK_RATE * 5); // die, wait out the 3 s respawn
    expect(dist(h.predicted(), me.spawn)).toBeLessThan(1e-6);
    expect(h.predictor.renderPos()).toEqual(h.predicted());
  });

  it('predicts shadow swaps and the death-mark dash exactly on a steady connection', () => {
    const h = harness(() => 4, 'shadeblade');
    h.run(TICK_RATE * 2);
    const start = h.predicted();
    h.corrections.length = 0;

    h.issue({ type: 'cast', slot: 'W', target: { x: start.x + 600, y: start.y } }); // shadow 600 toward the dummy
    h.run(10);
    h.issue({ type: 'move', target: { x: start.x + 200, y: start.y - 200 } });
    h.run(5);
    h.issue({ type: 'cast', slot: 'W', target: start }); // swap: now 600 from the dummy
    h.run(5);
    h.issue({ type: 'cast', slot: 'E', target: start });
    h.issue({ type: 'cast', slot: 'R', target: h.server.world.units.get(h.dummyId)!.pos });
    h.run(TICK_RATE * 6); // after the dash he walks back to the earlier move target; let him arrive

    expect(h.server.world.units.get(h.predictor.unit()!.id)!.cooldowns.R).toBeGreaterThan(0); // R really fired
    expect(Math.max(...h.corrections)).toBeLessThan(1e-6);
    expect(dist(h.predicted(), h.authoritative())).toBeLessThan(1e-6);
  });

  it('predicts walking around your own turret exactly, with minions marching past', () => {
    const h = harness(() => 4, undefined, true);
    h.run(TICK_RATE * 2);
    const start = h.predicted();
    const turret = [...h.server.world.units.values()].find((u) => u.def.kind === 'turret' && u.team === 'blue')!;
    h.corrections.length = 0;

    // Straight through the turret: he has to slide around it.
    h.issue({ type: 'move', target: { x: turret.pos.x + 600, y: turret.pos.y } });
    h.run(TICK_RATE * 9);

    const end = h.authoritative();
    expect(end.x).toBeCloseTo(turret.pos.x + 600, 6);
    expect(end.y).toBeCloseTo(start.y, 6);
    h.run(TICK_RATE * 22); // the first wave walks past him
    expect([...h.server.world.units.values()].some((u) => u.def.kind === 'minion')).toBe(true);
    expect(Math.max(...h.corrections)).toBeLessThan(1e-6);
    expect(dist(h.predicted(), end)).toBeLessThan(1e-6);
  });

  it('reports an instant blink ultimate exactly once, whenever the next snapshot arrives', () => {
    for (const latency of [0, 2, 3, 4, 7]) {
      const h = harness(() => latency, 'exiledblade');
      const world = h.server.world;
      const me = [...world.units.values()].find((u) => u.def.id === 'exiledblade')!;
      const foe = world.units.get(h.dummyId)!;
      me.ranks.R = 1;
      h.run(TICK_RATE);
      foe.statuses.push({ kind: 'airborne', remaining: 1, total: 1 });
      h.run(latency + 2);
      h.predictor.drainEvents();
      h.issue({ type: 'cast', slot: 'R', target: { ...foe.pos } });
      const seen: string[] = [];
      for (let i = 0; i < 30; i++) {
        h.run(1);
        seen.push(...h.predictor.drainEvents().map((e) => e.type));
      }
      expect(seen.filter((t) => t === 'lastBreath'), `latency ${latency}`).toHaveLength(1);
    }
  });

  /** Casts each slot in turn with everything learned, the target close by, and collects what the client shows. */
  function playKit(champ: string, casts: [AbilitySlot, number][]) {
    const h = harness(() => 4, champ);
    const world = h.server.world;
    const me = [...world.units.values()].find((u) => u.def.id === champ)!;
    const foe = world.units.get(h.dummyId)!;
    foe.pos = { x: me.pos.x + 300, y: me.pos.y };
    me.ranks = { Q: 1, W: 1, E: 1, R: 1 };
    h.run(TICK_RATE * 2);
    h.predictor.drainEvents();
    h.corrections.length = 0;
    const shown: string[] = [];
    const run = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        h.run(1);
        foe.hp = foe.stats.maxHp;
        shown.push(...h.predictor.drainEvents().map((e) => ('slot' in e ? `${e.type}${e.slot}` : e.type)));
      }
    };
    for (const [slot, wait] of casts) {
      h.issue({ type: 'cast', slot, target: { ...foe.pos } });
      run(wait);
    }
    run(TICK_RATE * 2);
    return { h, me, count: (event: string) => shown.filter((x) => x === event).length };
  }

  it("predicts the crocodile's whirl and dash exactly, and shows each once", () => {
    const { h, me, count } = playKit('crescentmaw', [['Q', 20], ['E', 30], ['R', 20]]);
    expect(me.cooldowns.Q).toBeGreaterThan(0);
    expect(me.cooldowns.E).toBeGreaterThan(0);
    expect(me.statuses.some((s) => s.kind === 'dominus')).toBe(true);
    for (const e of ['slashQ', 'castFiredQ', 'castFiredE', 'castFiredR']) expect(count(e), e).toBe(1);
    expect(Math.max(...h.corrections)).toBeLessThan(1e-6);
    expect(dist(h.predicted(), h.authoritative())).toBeLessThan(1e-6);
  });

  it("predicts the warden's leap, guard and answering strike, and shows each once", () => {
    const { h, me, count } = playKit('emberwarden', [['Q', 25], ['E', 75], ['R', 20]]);
    expect(me.cooldowns.Q).toBeGreaterThan(0);
    expect(me.statuses.some((s) => s.kind === 'grandmaster')).toBe(true);
    for (const e of ['castFiredQ', 'slashE', 'castFiredE', 'slashR', 'castFiredR']) expect(count(e), e).toBe(1);
    // The leap chases a unit the client only knows from snapshots, so a small correction is fine.
    expect(Math.max(...h.corrections)).toBeLessThan(50);
    expect(dist(h.predicted(), h.authoritative())).toBeLessThan(1e-6);
  });
});
