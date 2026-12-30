import { describe, expect, it } from 'vitest';
import { ARCANE_ASCENDANT, TICK_RATE } from '../sim/defs';
import { World } from '../sim/world';
import { ZoneClock } from './zoneClock';

/** Fires one artillery shot and plays the snapshots back `delay` ticks late, as online does. */
function play(delay: number) {
  const world = new World();
  const me = world.addUnit(ARCANE_ASCENDANT, 'blue', { x: 1000, y: 750 });
  const cast = () => world.issue({ type: 'cast', unitId: me.id, slot: 'R', target: { x: 2000, y: 750 } });
  cast();
  const clock = new ZoneClock();
  const shown: { tick: number; k: number }[] = [];
  let burstTick = -1;
  for (let tick = 1; tick < 60; tick++) {
    if (tick === 20) cast();
    world.step(1 / TICK_RATE);
    if (world.drainEvents().some((e) => e.type === 'zoneBurst')) burstTick = tick;
    clock.onSnapshot(tick, world.zones.map((z) => ({ ...z })), TICK_RATE, tick - 1 - delay);
    const renderTick = tick - delay;
    const [zone] = clock.at(renderTick, TICK_RATE);
    if (zone) shown.push({ tick: renderTick, k: 1 - zone.remaining / zone.total });
  }
  return { shown, burstTick };
}

describe('ZoneClock', () => {
  it('shows a blast at once and until the very tick its burst plays, however late that is', () => {
    for (const delay of [0, 2, 5]) {
      const { shown, burstTick } = play(delay);
      expect(burstTick).toBeGreaterThan(20);
      expect(shown[0].tick).toBe(20 - delay);
      expect(shown.at(-1)!.tick).toBe(burstTick - 1);
      expect(shown[0].k).toBeLessThan(0.12);
      expect(shown.at(-1)!.k).toBeGreaterThan(0.93);
      for (let i = 1; i < shown.length; i++) expect(shown[i].k).toBeGreaterThan(shown[i - 1].k);
    }
  });

  it('drops a blast whose caster left', () => {
    const clock = new ZoneClock();
    const zone = { id: 7, remaining: 0.6, total: 0.6 } as World['zones'][number];
    clock.onSnapshot(10, [zone], 30, 8);
    expect(clock.at(9, 30)).toHaveLength(1);
    clock.onSnapshot(12, [], 30, 10);
    expect(clock.at(10, 30)).toHaveLength(0);
  });
});
