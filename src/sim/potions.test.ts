import { describe, expect, it } from 'vitest';
import { IGNITE, POTION, TICK_RATE, VEILED_FIST, WAYFINDER } from './defs';
import { fromUnitSnapshot, parsePlayerCommand, toUnitSnapshot } from '../net/protocol';
import { World, potionOf } from './world';

const STEP = 1 / TICK_RATE;

function setup(hp = 200) {
  const world = new World();
  const me = world.addUnit(WAYFINDER, 'blue', { x: 1000, y: 750 });
  me.stats.hpRegen = 0; // only the potion heals
  me.hp = hp;
  const drink = () => world.issue({ type: 'potion', unitId: me.id });
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) world.step(STEP);
  };
  return { world, me, drink, run };
}

describe('Health Potions', () => {
  it('every champion starts with two', () => {
    expect(setup().me.potions).toBe(2);
  });

  it('heals 120 over 15 seconds, 4 every half second', () => {
    const { me, drink, run } = setup();
    drink();
    expect(me.potions).toBe(1);
    expect(me.hp).toBe(200);
    run(0.5 + STEP);
    expect(me.hp).toBeCloseTo(204);
    run(7);
    expect(me.hp).toBeCloseTo(260);
    run(10);
    expect(me.hp).toBeCloseTo(200 + POTION.heal);
    expect(potionOf(me)).toBeNull();
  });

  it("can't be drunk at full health or while dead", () => {
    const { me, drink } = setup(WAYFINDER.maxHp);
    drink();
    expect(me.potions).toBe(2);
    me.hp = 0;
    me.respawnIn = 5;
    drink();
    expect(me.potions).toBe(2);
  });

  it('a second one waits for the first, and needs a second between drinks', () => {
    const { me, drink, run } = setup();
    drink();
    drink();
    expect(me.potions).toBe(1); // still on its 1 s cooldown
    run(POTION.cooldown + STEP);
    drink();
    expect(me.potions).toBe(0);
    expect(potionOf(me)?.queued).toBe(1);
    run(14);
    expect(me.hp).toBeCloseTo(200 + POTION.heal, -1);
    run(15.5);
    expect(me.hp).toBeCloseTo(200 + 2 * POTION.heal);
    expect(potionOf(me)).toBeNull();
  });

  it('keeps going while stunned, and Grievous Wounds cuts it', () => {
    const { me, drink, run } = setup();
    me.statuses.push({ kind: 'stun', remaining: 3 }, { kind: 'grievousWounds', amount: IGNITE.grievousWounds, remaining: 30 });
    drink();
    run(15.1);
    expect(me.hp).toBeCloseTo(200 + POTION.heal * (1 - IGNITE.grievousWounds));
  });

  it('does not interrupt an attack or an order', () => {
    const { world, me, drink } = setup();
    world.issue({ type: 'move', unitId: me.id, target: { x: 2000, y: 750 } });
    drink();
    expect(me.order.kind).toBe('move');
  });

  it('travels over the wire', () => {
    const { me, drink } = setup();
    drink();
    const copy = fromUnitSnapshot(JSON.parse(JSON.stringify(toUnitSnapshot(me))));
    expect(copy.potions).toBe(1);
    expect(potionOf(copy)).toEqual(potionOf(me));
    expect(parsePlayerCommand({ type: 'potion', extra: 1 })).toEqual({ type: 'potion' });
    expect(new World().addUnit(VEILED_FIST, 'red', { x: 0, y: 0 }).potions).toBe(2);
  });
});
