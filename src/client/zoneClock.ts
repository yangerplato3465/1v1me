import type { Zone } from '../sim/world';

/**
 * Delayed blasts online. A new one shows as soon as the server says so, to give all the warning
 * there is, but its landing plays with the other events, on the render clock a little behind the
 * newest snapshot. So its flight is stretched to end exactly there; otherwise the shot would be
 * gone for a moment before its blast.
 */
export class ZoneClock {
  private readonly seen = new Map<number, { zone: Zone; landsAt: number; total: number }>();

  /** Takes a snapshot's zones. `renderTick` is the tick being drawn now. */
  onSnapshot(tick: number, zones: readonly Zone[], tickRate: number, renderTick: number): void {
    for (const zone of zones) {
      if (this.seen.has(zone.id)) continue;
      const landsAt = tick + Math.ceil(zone.remaining * tickRate - 1e-6);
      this.seen.set(zone.id, { zone, landsAt, total: zone.total - zone.remaining + (landsAt - renderTick) / tickRate });
    }
    // Gone before its time: its caster left the match.
    const live = new Set(zones.map((z) => z.id));
    for (const [id, s] of this.seen) if (!live.has(id) && tick < s.landsAt - 1) this.seen.delete(id);
  }

  /** The zones still to land at `renderTick`, with their time left and length on that clock. */
  at(renderTick: number, tickRate: number): Zone[] {
    const out: Zone[] = [];
    for (const [id, s] of this.seen) {
      if (s.landsAt <= renderTick) this.seen.delete(id);
      else out.push({ ...s.zone, remaining: (s.landsAt - renderTick) / tickRate, total: s.total });
    }
    return out;
  }
}
