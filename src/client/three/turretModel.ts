import { Color, Group, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { ChampionDef } from '../../sim/defs';
import type { Vec } from '../../sim/math';
import type { Team, Unit } from '../../sim/world';
import { modelHeight, teamColor, teamLight } from '../theme';
import { loadModel } from './gltfChampion';
import { ModelBase } from './models';
import { underFog } from './sightFog';

/** Made in art/turret.blend (tools/blender/turret.py). Metres, Y up. */
export const TURRET_FILE = 'turret.glb';
const FILE_HEIGHT = 4.5;
const FILE_CRYSTAL_HEIGHT = 4.04;

/** Seconds the tower takes to come down, and how far it sinks: all of it, into the ground. */
const FALL_SECONDS = 1.1;

/**
 * A turret: a stone tower with its team's banners, under a crystal that charges before each
 * shot. Destroyed, it sinks into the ground and leaves its plinth with the rubble on it. Until
 * the file loads it is simply not drawn.
 */
export class TurretModel extends ModelBase {
  /** Height of the crystal's center, where shots and the aggro beam come from. */
  readonly crystalHeight: number;
  private readonly holder = new Group();
  private readonly glows: MeshStandardMaterial[] = [];
  private tower: Object3D | null = null;
  private rubble: Object3D | null = null;
  private crystal: Object3D | null = null;
  private shards: Object3D | null = null;
  private t = 0;
  /** Seconds since it was destroyed; null while it stands. */
  private fallen: number | null = null;
  private seen = false;
  private disposed = false;

  constructor(def: ChampionDef, team: Team) {
    super();
    const scale = modelHeight(def) / FILE_HEIGHT;
    this.crystalHeight = FILE_CRYSTAL_HEIGHT * scale;
    this.holder.scale.setScalar(scale);
    this.holder.rotation.y = Math.PI / 4; // a banner toward the camera, not a corner
    this.body.add(this.holder);
    loadModel(TURRET_FILE)
      .then((gltf) => {
        if (!this.disposed) this.attach(gltf.scene.clone(), team);
      })
      .catch((err) => console.error(`${TURRET_FILE} failed to load`, err));
  }

  private attach(figure: Group, team: Team): void {
    // One of each material for the whole turret, so a hit flashes all of it.
    const owned = new Map<string, MeshStandardMaterial>();
    figure.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const from = mesh.material as MeshStandardMaterial;
      const glow = from.name === 'Glow';
      let material = owned.get(from.name);
      if (!material) {
        material = underFog(from.clone());
        if (from.name === 'Team') material.color.setHex(teamColor(team));
        if (glow) {
          material.color.setHex(teamColor(team)).lerp(new Color(teamLight(team)), 0.3);
          material.emissive.setHex(teamColor(team));
          this.glows.push(material);
        }
        owned.set(from.name, this.adopt(material));
      }
      mesh.material = material;
      mesh.castShadow = true;
      mesh.receiveShadow = !glow;
    });
    const part = (name: string) => figure.getObjectByName(name) ?? null;
    this.tower = part('tower');
    this.rubble = part('rubble');
    this.crystal = part('crystal');
    this.shards = part('shards');
    this.holder.add(figure);
  }

  update(unit: Unit, pos: Vec, alive: boolean, dt: number): void {
    this.t += dt;
    this.root.position.set(pos.x, 0, pos.y);
    if (alive) this.fallen = null;
    // One that was down before it was first seen doesn't fall again.
    else this.fallen = this.fallen === null ? (this.seen ? 0 : FALL_SECONDS) : this.fallen + dt;
    this.seen = true;
    const charge = alive && unit.windup ? 1 - unit.windup.remaining / unit.windup.total : 0;
    for (const glow of this.glows) glow.emissiveIntensity = 0.55 + charge * 2.4;
    if (this.tower && this.rubble && this.crystal && this.shards) {
      const k = this.fallen === null ? 0 : Math.min(1, this.fallen / FALL_SECONDS);
      const drop = -FILE_HEIGHT * 1.05 * k * k;
      this.tower.visible = this.crystal.visible = this.shards.visible = k < 1;
      this.rubble.visible = k > 0.35;
      this.tower.position.y = drop;
      this.tower.position.x = k > 0 ? Math.sin(this.t * 70) * 0.03 : 0;
      this.tower.rotation.z = k * 0.12;
      this.crystal.rotation.y += dt * (0.8 + charge * 6);
      this.crystal.position.y = FILE_CRYSTAL_HEIGHT + Math.sin(this.t * 1.5) * 0.06 + drop * 1.15;
      this.crystal.scale.setScalar(1 + charge * 0.22);
      // The shards circle the other way, and close in as it charges.
      this.shards.rotation.y -= dt * (0.6 + charge * 9);
      this.shards.position.y = this.crystal.position.y;
      this.shards.scale.setScalar(1 - charge * 0.18);
    }
    this.tick(dt, 1, 0.02);
  }

  override dispose(): void {
    this.disposed = true;
    super.dispose();
  }
}
