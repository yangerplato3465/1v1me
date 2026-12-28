import {
  AdditiveBlending,
  NormalBlending,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  SphereGeometry,
} from 'three';
import type { Projectile } from '../../sim/world';

const geometries = new Map<string, BufferGeometry>();
function geo(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = geometries.get(key);
  if (!g) {
    g = make();
    geometries.set(key, g);
  }
  return g;
}

const materials = new Map<string, MeshBasicMaterial>();
/** Missile materials are shared: unlit, and glows add light onto what's behind them. */
function glow(color: number, opacity: number, additive = true): MeshBasicMaterial {
  const key = `${color}:${opacity}:${additive}`;
  let m = materials.get(key);
  if (!m) {
    m = new MeshBasicMaterial({ color, transparent: opacity < 1 || additive, opacity, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending });
    materials.set(key, m);
  }
  return m;
}

export type MissileLook = 'turret' | 'minion' | 'attack' | 'bolt' | 'skillshot' | 'orb' | 'barrage' | 'shuriken' | 'tornado' | 'shock';

export interface MissileColors {
  main: number;
  light: number;
}

export const MARK_COLOR = 0xc77dff;
export const ULT_COLOR = 0xffd166;
/** The artillery mage's arcane blue. */
export const ARCANE_COLOR = 0x5cc8ff;

/**
 * A missile's 3D figure, built once from its look. Shapes stretch along local +X, the
 * direction of flight; update() places it and turns it to its heading.
 */
export class MissileView {
  readonly root = new Group();
  private readonly spinner: Mesh | Group | null = null;

  constructor(readonly look: MissileLook, p: Projectile, colors: MissileColors) {
    const add = (g: BufferGeometry, m: MeshBasicMaterial) => {
      const mesh = new Mesh(g, m);
      this.root.add(mesh);
      return mesh;
    };
    const sphere = (r: number) => geo(`s${r}`, () => new SphereGeometry(r, 12, 8));
    switch (look) {
      case 'turret':
        add(sphere(40), glow(colors.main, 0.45));
        add(sphere(16), glow(0xffffff, 1, false));
        break;
      case 'minion': {
        const fast = p.speed > 1000;
        add(sphere(fast ? 14 : 10), glow(colors.main, 0.5));
        add(sphere(fast ? 6 : 5), glow(colors.light, 1, false));
        break;
      }
      case 'attack':
        add(sphere(16), glow(colors.main, 0.45));
        add(sphere(7), glow(colors.light, 1, false));
        break;
      case 'bolt':
        add(sphere(24), glow(0x9be7ff, 0.45));
        add(sphere(9), glow(0xffffff, 1, false));
        break;
      case 'orb': {
        const w = p.kind === 'skillshot' ? p.width : 80;
        add(sphere(Math.round(w * 0.35)), glow(MARK_COLOR, 0.35));
        add(sphere(Math.round(w * 0.18)), glow(0xe9c6ff, 0.95, false));
        break;
      }
      case 'barrage': {
        const w = p.kind === 'skillshot' ? p.width : 300;
        add(geo(`bar-o${w}`, () => new BoxGeometry(220, 50, w * 0.7).translate(-110, 0, 0)), glow(ULT_COLOR, 0.3));
        add(geo(`bar-i${w}`, () => new BoxGeometry(220, 22, w * 0.25).translate(-110, 0, 0)), glow(0xfff3c4, 0.9));
        break;
      }
      case 'shuriken': {
        // A four-pointed star, spinning flat.
        this.spinner = new Mesh(geo('shuri', () => new OctahedronGeometry(38).scale(1, 0.12, 0.3)), glow(0xd9dde2, 1, false));
        const cross = new Mesh(geo('shuri', () => new OctahedronGeometry(38).scale(1, 0.12, 0.3)), glow(0xd9dde2, 1, false));
        cross.rotation.y = Math.PI / 2;
        this.spinner.add(cross);
        this.root.add(this.spinner);
        add(sphere(30), glow(colors.main, 0.3));
        break;
      }
      case 'tornado': {
        // A whirlwind funnel standing on the ground, narrow at the foot, as wide as it hits at the top.
        const w = p.kind === 'skillshot' ? p.width : 180;
        const funnel = new Group();
        const outer = new Mesh(geo(`tor-o${w}`, () => new ConeGeometry(w * 0.55, 300, 10, 1, true).rotateX(Math.PI).translate(0, 100, 0)), glow(0xcfe8ff, 0.28));
        const inner = new Mesh(geo(`tor-i${w}`, () => new ConeGeometry(w * 0.3, 260, 7, 1, true).rotateX(Math.PI).translate(0, 80, 0)), glow(0xffffff, 0.35));
        inner.rotation.y = 0.6;
        funnel.add(outer, inner);
        this.root.add(funnel);
        this.spinner = funnel;
        break;
      }
      case 'shock': {
        // A crackling orb: a soft halo around a spinning crystal of lightning.
        const w = p.kind === 'skillshot' ? p.width : 120;
        add(sphere(Math.round(w * 0.42)), glow(ARCANE_COLOR, 0.3));
        this.spinner = new Mesh(geo(`shock${w}`, () => new OctahedronGeometry(w * 0.26)), glow(0xd8f3ff, 0.9, false));
        this.root.add(this.spinner);
        add(sphere(Math.round(w * 0.12)), glow(0xffffff, 1, false));
        break;
      }
      case 'skillshot': {
        const w = p.kind === 'skillshot' ? p.width : 60;
        // A streak: a wide team-colored trail and a hot white core, with a bright head.
        add(geo(`ss-t${w}`, () => new CapsuleGeometry(w * 0.2, 90, 4, 8).rotateZ(Math.PI / 2).translate(-45, 0, 0)), glow(colors.main, 0.35));
        add(geo('ss-c', () => new CapsuleGeometry(5, 45, 4, 6).rotateZ(Math.PI / 2).translate(-22, 0, 0)), glow(0xffffff, 1, false));
        add(sphere(12), glow(colors.light, 1, false));
        break;
      }
    }
  }

  /** Places the missile at (x, height, y), heading along `angle` (sim radians). */
  update(x: number, y: number, height: number, angle: number, dt: number): void {
    this.root.position.set(x, height, y);
    this.root.rotation.y = -angle;
    if (this.spinner) this.spinner.rotation.y += dt * (this.look === 'tornado' ? 14 : 25);
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
