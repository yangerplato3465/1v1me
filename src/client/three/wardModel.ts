import { CylinderGeometry, Group, OctahedronGeometry, TorusGeometry } from 'three';
import type { ChampionDef } from '../../sim/defs';
import type { Vec } from '../../sim/math';
import type { Team, Unit } from '../../sim/world';
import { modelHeight, teamColor, teamLight } from '../theme';
import { ModelBase } from './models';

/** Built this tall, then scaled to the ward's height. */
const BUILT = 110;
const DROP_SECONDS = 0.22;
const SINK_SECONDS = 0.4;
/** Yours turn see-through once the enemy can't see them, as in LoL. */
const HIDDEN_OPACITY = 0.55;

// Shared by every ward, and never changed.
const POST = new CylinderGeometry(7, 12, 48, 6).translate(0, 24, 0);
const FOOT = new CylinderGeometry(19, 25, 10, 7).translate(0, 5, 0);
const COLLAR = new CylinderGeometry(13, 11, 9, 6).translate(0, 45, 0);
const RIBBON = new CylinderGeometry(11.4, 12.4, 10, 6).translate(0, 26, 0);
/** One of the two horns that hold the eye: most of a half ring, standing on the post. */
const HORN = new TorusGeometry(27, 5, 5, 9, Math.PI * 0.74).rotateZ(-Math.PI / 2).translate(0, 76, 0);
const EYE = new OctahedronGeometry(17).scale(0.8, 1.2, 0.8);

/** A stealth ward: a carved post whose two horns hold a glowing eye. */
export class WardModel extends ModelBase {
  private readonly eye;
  private readonly figure = new Group();
  private t = Math.random() * 6;

  constructor(def: ChampionDef, team: Team, private readonly allied: boolean) {
    super();
    this.figure.scale.setScalar(modelHeight(def) / BUILT);
    this.body.add(this.figure);
    const wood = this.mat(0x7a5736);
    const stone = this.mat(0x8b8f86, { rough: 0.9 });
    const cloth = this.mat(teamColor(team));
    const gold = this.mat(0xd9ae55, { metal: 0.45, rough: 0.4 });
    this.mesh(POST, wood, this.figure);
    this.mesh(FOOT, stone, this.figure);
    this.mesh(RIBBON, cloth, this.figure);
    this.mesh(COLLAR, gold, this.figure);
    this.mesh(HORN, gold, this.figure);
    this.mesh(HORN, gold, this.figure).rotation.y = Math.PI;
    this.figure.rotation.y = -Math.PI / 4; // the horns spread across the screen
    this.eye = this.mesh(EYE, this.mat(teamLight(team), { emissive: teamColor(team), emissiveIntensity: 0.9 }), this.figure);
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.t += dt;
    this.root.visible = alive;
    this.root.position.set(pos.x, 0, pos.y);
    const life = unit.statuses.find((s) => s.kind === 'ward');
    const age = life?.kind === 'ward' ? life.total - life.remaining : 1;
    const left = life?.remaining ?? 0;
    // Driven into the ground when placed; sinks back into it as it runs out.
    const drop = Math.max(0, 1 - age / DROP_SECONDS);
    const sink = Math.max(0, 1 - left / SINK_SECONDS);
    this.body.position.y = 90 * drop * drop - BUILT * sink;
    this.eye.position.y = 78 + Math.sin(this.t * 2.2) * 2.5;
    this.eye.rotation.y += dt * 1.4;
    const seen = unit.statuses.find((s) => s.kind === 'seen')?.remaining ?? 0;
    const shown = Math.min(1, seen / 0.35);
    this.tick(dt, this.allied ? HIDDEN_OPACITY + (1 - HIDDEN_OPACITY) * shown : shown, 0.12);
  }
}
