import type { Vec } from './math';
import { seesCircle, seesLine, type Sight } from './sight';
import { isChampion, type GameView, type Projectile, type Shadow, type SimEvent, type Team, type Unit, type WindWall, type World, type Zone } from './world';

/** An enemy champion out of sight, as it was when last seen: what the scoreboard goes by. */
export interface LastSeen {
  id: number;
  team: Team;
  champ: string;
  level: number;
  item: string | null;
  potions: number;
  summoners: Unit['summoners'];
}

const lookAt = (u: Unit): LastSeen => ({ id: u.id, team: u.team, champ: u.def.id, level: u.level, item: u.item, potions: u.potions, summoners: u.summoners });

/**
 * The match as one side sees it: everything of its own, and of the enemy's only what is in its
 * sight. The server sends each player this and nothing more, and offline play draws it.
 */
export class Knowledge implements GameView {
  units: ReadonlyMap<number, Unit> = new Map();
  projectiles: readonly Projectile[] = [];
  shadows: readonly Shadow[] = [];
  walls: readonly WindWall[] = [];
  zones: readonly Zone[] = [];
  sights: readonly Sight[] = [];
  private readonly looks = new Map<number, LastSeen>();

  constructor(
    private readonly world: World,
    readonly team: Team,
  ) {
    this.update();
  }

  /** Looks again. Call it after every step. */
  update(): void {
    const { world, team } = this;
    const inSight = <T extends { team: Team; pos: Vec }>(all: readonly T[]) => all.filter((x) => x.team === team || world.sees(team, x.pos));
    const units = new Map<number, Unit>();
    for (const u of world.units.values()) {
      const seen = world.canSee(team, u);
      if (seen) units.set(u.id, u);
      if (u.team !== team && isChampion(u) && (seen || !this.looks.has(u.id))) this.looks.set(u.id, lookAt(u));
    }
    for (const id of this.looks.keys()) if (!world.units.has(id)) this.looks.delete(id);
    this.units = units;
    this.projectiles = inSight(world.projectiles);
    this.shadows = inSight(world.shadows);
    this.walls = inSight(world.walls);
    // A shot coming out of the dark doesn't say where from: it drops straight down.
    this.zones = world.zones.flatMap((z) => {
      if (z.team === team || world.sees(team, z.from)) return z;
      return seesCircle(world, team, z.pos, z.radius) ? { ...z, from: z.pos } : [];
    });
    this.sights = world.sights.filter((s) => s.team === team);
  }

  /** The enemy champions out of sight. */
  get missing(): LastSeen[] {
    return [...this.looks.values()].filter((l) => !this.units.has(l.id));
  }

  isAlive(u: Unit): boolean {
    return this.world.isAlive(u);
  }

  canSee(team: Team, u: Unit): boolean {
    return team === this.team ? u.team === team || this.units.has(u.id) : this.world.canSee(team, u);
  }

  /** The events of the last step this side gets to know about. */
  events(all: readonly SimEvent[]): SimEvent[] {
    if (!this.world.fogOfWar) return [...all];
    return all.flatMap((ev) => this.witnessed(ev) ?? []);
  }

  private witnessed(ev: SimEvent): SimEvent | null {
    const { world, team } = this;
    const mine = (id: number) => world.units.get(id)?.team === team;
    /** One of its own, or an enemy in view. One that has just left the match goes by where that was. */
    const known = (id: number, pos?: Vec) => mine(id) || this.units.has(id) || (!world.units.has(id) && !!pos && world.sees(team, pos));
    switch (ev.type) {
      case 'gameOver':
        return ev;
      case 'death':
        // Your own kills and the fall of champions and turrets are announced wherever they happen.
        return known(ev.unitId, ev.pos) || mine(ev.killerId) || ev.kind === 'champion' || ev.kind === 'turret' ? ev : null;
      case 'damage':
        return known(ev.targetId, ev.pos) ? ev : null;
      case 'blink':
      case 'swap': {
        if (mine(ev.unitId)) return ev;
        // In or out of the dark, only the end in view shows.
        const from = world.sees(team, ev.from);
        const to = world.sees(team, ev.to);
        return from || to ? { ...ev, from: from ? ev.from : ev.to, to: to ? ev.to : ev.from } : null;
      }
      case 'wardPlaced':
        return mine(ev.unitId) || world.sees(team, ev.pos) ? ev : null;
      case 'beam':
        return known(ev.unitId) || seesLine(world, team, ev.pos, ev.dir, ev.range) ? ev : null;
      case 'zoneBurst':
        return ev.team === team || seesCircle(world, team, ev.pos, ev.radius) ? ev : null;
      case 'skillshotExpired':
      case 'blocked':
        return ev.team === team || world.sees(team, ev.pos) ? ev : null;
      default:
        return known(ev.unitId, 'pos' in ev ? ev.pos : undefined) ? ev : null;
    }
  }
}
