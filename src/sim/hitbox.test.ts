import { describe, expect, it } from 'vitest';
import { MELEE_MINION, TICK_RATE, WAYFINDER, type ChampionDef } from './defs';
import { add, fromAngle, scale, type Vec } from './math';
import { World, type SimEvent } from './world';

const STEP = 1 / TICK_RATE;

/** Fires Wayfinder's Q (120 wide) past a target, along `travel`, with its path offset from the target by `offset`. */
function shootPast(targetDef: ChampionDef, offset: Vec, travel: Vec): boolean {
  const world = new World();
  const target = world.addUnit(targetDef, 'red', { x: 3000, y: 800 });
  const path = add(target.pos, offset);
  const me = world.addUnit(WAYFINDER, 'blue', add(path, scale(travel, -500)));
  world.issue({ type: 'cast', unitId: me.id, slot: 'Q', target: add(path, scale(travel, 500)) });
  const events: SimEvent[] = [];
  for (let i = 0; i < TICK_RATE * 1.5; i++) {
    world.step(STEP);
    events.push(...world.drainEvents());
  }
  return events.some((e) => e.type === 'damage' && e.targetId === target.id);
}

describe('skillshot hitboxes are plain circles, like LoL', () => {
  it('a bolt hits when its edge reaches the champion circle, from any side', () => {
    // Wayfinder's radius is 65 and the bolt is 120 wide: hits reach 125 from the center.
    for (let i = 0; i < 8; i++) {
      const travel = fromAngle((i / 8) * Math.PI * 2);
      const side = { x: -travel.y, y: travel.x };
      expect(shootPast(WAYFINDER, scale(side, 115), travel)).toBe(true);
      expect(shootPast(WAYFINDER, scale(side, 135), travel)).toBe(false);
    }
  });

  it('minions use their own radius', () => {
    const across = { x: 0, y: 1 };
    const reach = MELEE_MINION.radius + 60;
    expect(shootPast(MELEE_MINION, { x: reach - 10, y: 0 }, across)).toBe(true);
    expect(shootPast(MELEE_MINION, { x: reach + 10, y: 0 }, across)).toBe(false);
  });
});
