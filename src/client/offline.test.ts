import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SUMMONERS, PLAYABLE, START_LEVELS, WAYFINDER } from '../sim/defs';
import type { World } from '../sim/world';
import { OfflineLobby, OfflineSession } from './offline';

describe('offline practice', () => {
  it.each(START_LEVELS)('starts you and the bot at level %i, both with their points to spend', (level) => {
    const session = new OfflineSession(WAYFINDER, DEFAULT_SUMMONERS, WAYFINDER, level);
    // The match itself, not what your side sees of it.
    const { world } = session as unknown as { world: World };
    const me = world.units.get(session.playerId)!;
    const bot = [...world.units.values()].find((u) => u.team !== me.team && u.def.id === WAYFINDER.id)!;
    expect([me, bot].map((u) => [u.level, u.skillPoints])).toEqual([[level, level], [level, level]]);
    session.update(0.1);
    expect(me.skillPoints).toBe(level);
    // The bot spends its own at once, the ultimate included when it has one to learn.
    expect(bot.skillPoints).toBe(0);
    expect(bot.ranks.R).toBe(level >= 6 ? 1 : 0);
  });

  it('carries the level from the menu through champion select into the match', async () => {
    vi.useFakeTimers();
    try {
      const lobby = new OfflineLobby(DEFAULT_SUMMONERS, WAYFINDER.id, 6);
      const seen: (number | undefined)[] = [];
      lobby.onSelect((state) => seen.push(state.startLevel));
      lobby.pick({ champ: PLAYABLE[1].id, lock: true });
      await vi.advanceTimersByTimeAsync(10_000);
      const session = await lobby.ready;
      expect(new Set(seen)).toEqual(new Set([6]));
      expect(session.view.units.get(session.playerId)).toMatchObject({ level: 6, skillPoints: 6, def: { id: PLAYABLE[1].id } });
    } finally {
      vi.useRealTimers();
    }
  });
});
