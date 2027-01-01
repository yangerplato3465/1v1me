import { t } from './i18n';
import { BOT_SUMMONERS, PracticeBot } from '../sim/bot';
import { DEFAULT_SUMMONERS, FOUNTAINS, PLAYABLE, START_LEVEL, TICK_RATE, WAYFINDER, type ChampionDef, type StartLevel, type SummonerId, type SummonerSlot } from '../sim/defs';
import { Knowledge, type LastSeen } from '../sim/knowledge';
import { Lane } from '../sim/lane';
import { dist, lerpVec, type Vec } from '../sim/math';
import { NO_SCORE, World, type PlayerCommand, type Projectile, type Score, type Shadow, type SimEvent, type Unit } from '../sim/world';
import { ChampSelect } from '../net/champSelect';
import type { PickMessage, SelectState } from '../net/protocol';
import type { Lobby, Session } from './session';

const STEP = 1 / TICK_RATE;
/** Positions that jump further than this in one tick (respawns) snap instead of sliding. */
const SNAP_DISTANCE = 200;

/** Runs the sim in the browser against the practice bot. No server needed. */
export class OfflineSession implements Session {
  /** What your side sees of the match. */
  readonly view: Knowledge;
  readonly playerId: number;
  readonly tickRate = TICK_RATE;
  private readonly world: World;
  private readonly bot: PracticeBot;
  private readonly lane: Lane;
  private readonly prev = new Map<number, Vec>();
  private acc = 0;

  constructor(champ: ChampionDef = PLAYABLE[0], summoners: Record<SummonerSlot, SummonerId> = DEFAULT_SUMMONERS, opponent: ChampionDef = WAYFINDER, startLevel: StartLevel = START_LEVEL) {
    const world = new World();
    this.lane = new Lane(world);
    const player = world.addUnit(champ, 'blue', FOUNTAINS.blue, { level: startLevel, summoners });
    const enemy = world.addUnit(opponent, 'red', FOUNTAINS.red, { level: startLevel, summoners: BOT_SUMMONERS });
    this.world = world;
    this.view = new Knowledge(world, player.team);
    this.playerId = player.id;
    enemy.autoAttack = true;
    this.bot = new PracticeBot(world, enemy.id, player.id);
  }

  send(cmd: PlayerCommand): void {
    this.world.issue({ ...cmd, unitId: this.playerId });
  }

  update(dt: number): SimEvent[] {
    // Fixed-step simulation; rendering interpolates between the last two ticks.
    const events: SimEvent[] = [];
    this.acc += dt;
    while (this.acc >= STEP) {
      for (const u of this.world.units.values()) this.prev.set(u.id, { ...u.pos });
      for (const id of this.prev.keys()) if (!this.world.units.has(id)) this.prev.delete(id);
      this.lane.update(STEP);
      this.bot.update(STEP);
      this.world.step(STEP);
      this.view.update();
      events.push(...this.view.events(this.world.drainEvents()));
      this.acc -= STEP;
    }
    return events;
  }

  renderPos(u: Unit): Vec {
    const p = this.prev.get(u.id);
    return p && dist(p, u.pos) < SNAP_DISTANCE ? lerpVec(p, u.pos, this.acc / STEP) : u.pos;
  }

  projectilePos(p: Projectile): Vec {
    return lerpVec(p.prev, p.pos, this.acc / STEP);
  }

  shadowPos(s: Shadow): Vec {
    return dist(s.prev, s.pos) < SNAP_DISTANCE ? lerpVec(s.prev, s.pos, this.acc / STEP) : s.pos;
  }

  get missing(): LastSeen[] {
    return this.view.missing;
  }

  score(unitId: number): Readonly<Score> {
    return this.world.scores.get(unitId) ?? NO_SCORE;
  }

  status(): string {
    return t().status.offline;
  }
}

const YOU = 'you';
const BOT = 'bot';

/** Champion select in the browser, against the practice bot (the Wayfinder unless you choose another). */
export class OfflineLobby implements Lobby {
  readonly roomCode = null;
  readonly ready: Promise<Session>;
  selectState: SelectState | null = null;
  private readonly select = new ChampSelect();
  private readonly listeners: ((state: SelectState) => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(summoners: Record<SummonerSlot, SummonerId> = DEFAULT_SUMMONERS, opponent: string = WAYFINDER.id, private readonly startLevel: StartLevel = START_LEVEL) {
    this.select.add(YOU, 'blue', summoners);
    this.select.add(BOT, 'red', BOT_SUMMONERS, PLAYABLE.some((c) => c.id === opponent) ? opponent : WAYFINDER.id);
    this.ready = new Promise((resolve) => {
      let last = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now();
        const done = this.select.update((now - last) / 1000);
        last = now;
        this.emit();
        if (done) {
          this.leave();
          const seat = this.select.seats.find((s) => s.id === YOU)!;
          const bot = this.select.seats.find((s) => s.id === BOT)!;
          const def = (id: string | null) => PLAYABLE.find((c) => c.id === id);
          resolve(new OfflineSession(def(seat.champ) ?? PLAYABLE[0], seat.summoners, def(bot.champ) ?? WAYFINDER, startLevel));
        }
      }, 100);
    });
    queueMicrotask(() => this.emit());
  }

  onSelect(listener: (state: SelectState) => void): void {
    this.listeners.push(listener);
  }

  pick(msg: PickMessage): void {
    this.select.pick(YOU, msg);
    this.emit();
  }

  loaded(percent: number): void {
    this.select.setLoaded(YOU, percent);
  }

  leave(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private emit(): void {
    this.selectState = { ...this.select.stateFor(YOU), startLevel: this.startLevel };
    for (const listener of this.listeners) listener(this.selectState);
  }
}
