import { describe, expect, it } from 'vitest';
import { parsePlayerCommand } from '../net/protocol';
import {
  ARCANE_ASCENDANT,
  EXILED_BLADE,
  ITEMS,
  PLAYABLE,
  START_LEVEL,
  STARTER_ITEMS,
  TICK_RATE,
  WAYFINDER,
  atRank,
} from './defs';
import { mitigate, World, statsAt, type SimEvent } from './world';

const STEP = 1 / TICK_RATE;

function run(world: World, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    world.step(STEP);
    events.push(...world.drainEvents());
  }
  return events;
}

const damageTo = (events: SimEvent[], id: number) =>
  events.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === id).map((e) => e.amount);

describe("Howling Abyss starting items (the Guardian's items)", () => {
  it('offers the four Guardian items at 950 gold, and every champion suggests one', () => {
    expect(STARTER_ITEMS.map((i) => i.name)).toEqual(["Guardian's Blade", "Guardian's Hammer", "Guardian's Orb", "Guardian's Horn"]);
    for (const item of STARTER_ITEMS) {
      expect(item.cost).toBe(950);
      expect(item.stats.maxHp).toBe(150);
    }
    for (const def of PLAYABLE) expect(ITEMS[def.starterItem!]).toBeDefined();
  });

  it('buys one item once: its stats apply, and its health is added to current health', () => {
    const world = new World();
    const me = world.addUnit(WAYFINDER, 'blue', { x: 500, y: 800 }, { level: START_LEVEL });
    const before = { ...me.stats };
    const hp = me.hp;
    world.issue({ type: 'buy', unitId: me.id, item: 'guardiansBlade' });
    expect(me.item).toBe('guardiansBlade');
    expect(me.stats.attackDamage).toBeCloseTo(before.attackDamage + 30);
    expect(me.stats.maxHp).toBeCloseTo(before.maxHp + 150);
    expect(me.stats.abilityHaste).toBe(15);
    expect(me.hp).toBeCloseTo(hp + 150);
    expect(world.drainEvents()).toContainEqual({ type: 'itemBought', unitId: me.id, item: 'guardiansBlade' });

    // Unique: a second pick changes nothing.
    world.issue({ type: 'buy', unitId: me.id, item: 'guardiansHammer' });
    expect(me.item).toBe('guardiansBlade');
    expect(me.stats.lifeSteal).toBe(0);
  });

  it('keeps the item through level-ups', () => {
    const world = new World();
    const me = world.addUnit(WAYFINDER, 'blue', { x: 500, y: 800 }, { level: START_LEVEL });
    world.buy(me, 'guardiansOrb');
    world.gainXp(me, 10_000);
    expect(me.stats.abilityPower).toBe(50);
    expect(me.stats.maxHp).toBeCloseTo(statsAt(WAYFINDER, me.level).maxHp + 150);
  });

  it("Guardian's Blade: 15 ability haste shortens cooldowns to 100/115", () => {
    const world = new World();
    const me = world.addUnit(WAYFINDER, 'blue', { x: 500, y: 800 }, { level: START_LEVEL });
    world.buy(me, 'guardiansBlade');
    me.ranks.Q = 1;
    world.issue({ type: 'cast', unitId: me.id, slot: 'Q', target: { x: 900, y: 800 } });
    run(world, 0.5);
    const full = atRank(WAYFINDER.abilities.Q!.cooldown, 1);
    expect(me.cooldowns.Q).toBeCloseTo((full * 100) / 115 - 0.5, 1);
  });

  it("Guardian's Hammer: basic attacks heal for 5% of their damage", () => {
    const world = new World();
    const me = world.addUnit(EXILED_BLADE, 'blue', { x: 1000, y: 800 }, { level: START_LEVEL });
    const dummy = world.addUnit(WAYFINDER, 'red', { x: 1100, y: 800 }, { level: START_LEVEL });
    world.buy(me, 'guardiansHammer');
    me.hp = 300;
    world.issue({ type: 'attack', unitId: me.id, targetId: dummy.id });
    const events = run(world, 1);
    const hits = damageTo(events, dummy.id);
    expect(hits.length).toBeGreaterThan(0);
    const regen = me.stats.hpRegen * 1;
    expect(me.hp - 300).toBeCloseTo(hits.reduce((a, b) => a + b, 0) * 0.05 + regen, 0);
  });

  it("Guardian's Horn: blocks 15 from each champion attack, but not from minions", () => {
    const world = new World();
    const attacker = world.addUnit(WAYFINDER, 'blue', { x: 1000, y: 800 }, { level: START_LEVEL });
    const plain = world.addUnit(WAYFINDER, 'red', { x: 1400, y: 800 }, { level: START_LEVEL });
    const horned = world.addUnit(WAYFINDER, 'red', { x: 1400, y: 900 }, { level: START_LEVEL });
    world.buy(horned, 'guardiansHorn');
    world.issue({ type: 'attack', unitId: attacker.id, targetId: plain.id });
    const a = damageTo(run(world, 1.2), plain.id)[0];
    world.issue({ type: 'attack', unitId: attacker.id, targetId: horned.id });
    const b = damageTo(run(world, 2), horned.id)[0];
    // The block comes before armor.
    expect(a).toBeCloseTo(mitigate(attacker.stats.attackDamage, 'physical', plain));
    expect(b).toBeCloseTo(mitigate(attacker.stats.attackDamage - 15, 'physical', horned));
  });

  it("Recovery: the Horn adds 20 health per 5 s; the Orb adds 10 mana per 5 s, or 15 health without mana", () => {
    const base = statsAt(WAYFINDER, START_LEVEL);
    expect(statsAt(WAYFINDER, START_LEVEL, 'guardiansHorn').hpRegen).toBeCloseTo(base.hpRegen + 4);
    expect(statsAt(WAYFINDER, START_LEVEL, 'guardiansOrb').manaRegen).toBeCloseTo(base.manaRegen + 2);
    expect(statsAt(ARCANE_ASCENDANT, START_LEVEL, 'guardiansOrb').hpRegen).toBeCloseTo(statsAt(ARCANE_ASCENDANT, START_LEVEL).hpRegen);
    // Exiled Blade uses Flow: no mana, so the Orb gives health instead.
    const flow = statsAt(EXILED_BLADE, START_LEVEL);
    const orb = statsAt(EXILED_BLADE, START_LEVEL, 'guardiansOrb');
    expect(orb.hpRegen).toBeCloseTo(flow.hpRegen + 3);
    expect(orb.manaRegen).toBe(flow.manaRegen);
  });

  it('accepts only known items over the network', () => {
    expect(parsePlayerCommand({ type: 'buy', item: 'guardiansHorn' })).toEqual({ type: 'buy', item: 'guardiansHorn' });
    expect(parsePlayerCommand({ type: 'buy', item: 'infinityEdge' })).toBeNull();
    expect(parsePlayerCommand({ type: 'buy', item: 3 })).toBeNull();
  });
});
