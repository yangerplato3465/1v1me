// For tests only: a match over a bad connection.
import { Authority } from '../net/authority';
import type { CommandMessage, Snapshot } from '../net/protocol';
import { TICK_RATE } from '../sim/defs';
import type { Vec } from '../sim/math';
import type { PlayerCommand } from '../sim/world';
import { Predictor } from './prediction';

export const STEP = 1 / TICK_RATE;

/**
 * A server and one predicting client joined by a fake network. Each direction delays
 * messages by `latency(tick)` ticks; JSON round-tripping stands in for serialization.
 */
export function laggyMatch(latency: (tick: number) => number, champ?: string, lane = false) {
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
    unitId,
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
