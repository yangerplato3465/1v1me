import {
  AdditiveBlending,
  NormalBlending,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import type { Projectile } from '../../sim/world';
import { BarrageBody } from './barrage';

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
function glow(color: number, opacity: number, additive = true, toneMapped = true): MeshBasicMaterial {
  const key = `${color}:${opacity}:${additive}:${toneMapped}`;
  let m = materials.get(key);
  if (!m) {
    m = new MeshBasicMaterial({ color, transparent: opacity < 1 || additive, opacity, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending, toneMapped });
    materials.set(key, m);
  }
  return m;
}

export type MissileLook = 'turret' | 'minion' | 'attack' | 'bolt' | 'skillshot' | 'arcane' | 'orb' | 'barrage' | 'shuriken' | 'tornado' | 'shock' | 'sonic';

/** Rune Orb's gold: the orb, its mark and its detonation (Ezreal's Essence Flux colors). */
export const FLUX_GOLD = 0xffc24a;
export const FLUX_ORANGE = 0xff8a26;
export const FLUX_CORE = 0xfff3c4;

/** The monk's ki: Sonic Wave's crescent and its mark. */
export const KI_COLOR = 0xffb347;

const crescentMaterials = new Map<number, MeshBasicMaterial>();
/** Crescents carry their fade in vertex alpha, so one material per color serves every size. */
function crescentGlow(color: number): MeshBasicMaterial {
  let m = crescentMaterials.get(color);
  if (!m) {
    m = new MeshBasicMaterial({ color, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false });
    crescentMaterials.set(color, m);
  }
  return m;
}

/**
 * A flat crescent bulging forward along +X, lying level so the top-down camera sees its
 * whole curve: `span` across its tips (the missile's hit width), `band` thick. Vertex alpha
 * fades it toward both tips and both edges, so it glows instead of reading as a solid shape.
 */
function crescent(span: number, band: number, sweep = 1.25): BufferGeometry {
  const half = sweep / 2;
  const r = span / 2 / Math.sin(half);
  const rows = [-0.5, 0, 0.5];
  const n = 24;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -half + (i / n) * sweep;
    const tip = 1 - Math.pow(Math.abs(a) / half, 2);
    for (const row of rows) {
      const rr = r + row * band;
      pos.push(Math.cos(a) * rr - r, 0, Math.sin(a) * rr);
      const edge = row === 0 ? 1 : 0;
      col.push(1, 1, 1, tip * edge);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 2; k++) {
      const a = i * 3 + k;
      const b = a + 3;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  g.setIndex(idx);
  return g;
}

/**
 * A comet lying along -X from its head at the origin: rounded at the front, tapering to
 * nothing behind, `width` across at its widest. Vertex alpha fades it toward its edges and
 * its tail. `upright` stands it on edge (across Y) instead of flat (across Z), so a pair of
 * them crossed keeps its body from any angle.
 */
function comet(length: number, width: number, upright: boolean): BufferGeometry {
  const n = 22;
  const front = width * 0.28;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const x = front - (front + length) * s;
    const nose = Math.min(1, s / 0.07);
    const half = (width / 2) * Math.sqrt(nose) * Math.pow(1 - s, 1.15);
    const along = Math.pow(1 - s, 1.3);
    for (const row of [-1, 0, 1]) {
      if (upright) pos.push(x, row * half, 0);
      else pos.push(x, 0, row * half);
      col.push(1, 1, 1, row === 0 ? along : 0);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 2; k++) {
      const a = i * 3 + k;
      const b = a + 3;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  g.setIndex(idx);
  return g;
}

/**
 * A whirlwind's funnel standing on the ground: narrower at its foot, `width` across at the
 * top, little less at the ground it hits, `bands` streaks of air twisting up round it in vertex alpha.
 */
function funnel(width: number, height: number, bands: number, twist: number, alpha: number): BufferGeometry {
  const rings = 12;
  const segs = 40;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const v = j / rings;
    const r = (width / 2) * (0.62 + 0.38 * Math.pow(v, 0.85));
    const fade = Math.min(1, v / 0.12) * Math.min(1, (1 - v) / 0.25);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * r, v * height, Math.sin(a) * r);
      const stripe = Math.pow(0.5 + 0.5 * Math.cos(bands * a + twist * v * Math.PI * 2), 4);
      col.push(1, 1, 1, alpha * (0.06 + 0.94 * stripe) * fade);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i;
      const b = a + segs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  g.setIndex(idx);
  return g;
}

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
  /** Sonic Wave's crescents, which throb as it flies. */
  private readonly waves: Mesh[] = [];
  /** The whirlwind's layers, each turning at its own speed. */
  private funnels: Mesh[] = [];
  private readonly barrage: BarrageBody | null = null;
  private age = 0;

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
      case 'bolt': {
        // Arcane Shift's bolt: a gold star spinning in a cyan halo.
        add(sphere(30), glow(0x6fe3ff, 0.32));
        add(sphere(16), glow(0xffd770, 0.6));
        this.spinner = new Mesh(geo('bolt-star', () => new OctahedronGeometry(20).scale(1.6, 0.35, 0.6)), glow(0xfff4c8, 1, false));
        this.root.add(this.spinner);
        add(sphere(8), glow(0xffffff, 1, false));
        break;
      }
      case 'sonic': {
        // Sonic Wave: three crescents of sound, the front one white-hot, as wide as it hits.
        const w = p.kind === 'skillshot' ? p.width : 120;
        const span = w;
        for (const [offset, band, color, scale] of [
          [0, 30, 0xfff1c9, 1],
          [-34, 26, KI_COLOR, 0.86],
          [-66, 20, 0xff8a3d, 0.7],
        ] as const) {
          const m = new Mesh(geo(`sonic${Math.round(span * scale)}:${band}`, () => crescent(span * scale, band)), crescentGlow(color));
          m.position.x = offset;
          this.root.add(m);
          this.waves.push(m);
        }
        add(sphere(18), glow(KI_COLOR, 0.5));
        add(sphere(8), glow(0xffffff, 1, false));
        break;
      }
      case 'arcane': {
        // Arcane Bolt: a gold comet. A white-hot lance of a head inside a gold sheath exactly
        // as wide as it hits, a long tapering tail, glints spiraling round it.
        const w = p.kind === 'skillshot' ? p.width : 120;
        for (const [length, width, color] of [
          [360, w, 0xffa92e],
          [270, w * 0.52, 0xffd36b],
          [190, w * 0.2, 0xffffff],
        ] as const) {
          for (const upright of [false, true]) {
            add(geo(`comet${length}:${Math.round(width)}:${upright}`, () => comet(length, width, upright)), crescentGlow(color));
          }
        }
        add(sphere(Math.round(w * 0.36)), glow(0xffb340, 0.3, true, false));
        add(sphere(15), glow(0xffffff, 1, false, false));
        const spike = add(geo('arc-spike', () => new OctahedronGeometry(16).scale(2.8, 0.55, 0.55)), glow(0xfff6dc, 1, false, false));
        spike.position.x = 14;
        const glints = new Group();
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          const g = new Mesh(geo('arc-glint', () => new OctahedronGeometry(7).scale(2.2, 0.6, 0.6)), glow(0xffe7a0, 1, true, false));
          g.position.set(-26, Math.cos(a) * w * 0.3, Math.sin(a) * w * 0.3);
          glints.add(g);
        }
        this.root.add(glints);
        this.spinner = glints;
        break;
      }
      case 'orb': {
        // Rune Orb: a ball of gold arcana, hot-white at its heart, in a cage of turning rune
        // rings; as wide as it hits.
        const w = p.kind === 'skillshot' ? p.width : 160;
        // Kept out of tone mapping, so the stacked glows stay orange instead of bleaching white.
        add(sphere(Math.round(w * 0.44)), glow(0xd2560f, 0.3, true, false));
        add(sphere(Math.round(w * 0.31)), glow(FLUX_ORANGE, 0.42, true, false));
        add(sphere(Math.round(w * 0.19)), glow(FLUX_GOLD, 0.6, true, false));
        add(sphere(Math.round(w * 0.08)), glow(0xfff0c0, 1, false, false));
        const cage = new Group();
        for (const [rx, rz, k] of [[Math.PI / 2, 0, 1], [0.35, 1.1, 0.92], [-0.35, -1.1, 0.84]] as const) {
          const ring = new Mesh(geo(`orb-ring${Math.round(w * k)}`, () => new TorusGeometry(w * 0.36 * k, 2.6, 6, 48)), glow(0xffd36b, 0.75, true, false));
          ring.rotation.set(rx, 0, rz);
          cage.add(ring);
        }
        this.root.add(cage);
        this.spinner = cage;
        break;
      }
      case 'barrage': {
        // Skyline Barrage: a burning crescent as wide as it hits.
        this.barrage = new BarrageBody(p.kind === 'skillshot' ? p.width : 320, p.speed);
        this.root.add(this.barrage.root);
        break;
      }
      case 'shuriken': {
        // A four-pointed star, spinning flat, as wide as it hits.
        const r = (p.kind === 'skillshot' ? p.width : 100) / 2;
        this.spinner = new Mesh(geo(`shuri${r}`, () => new OctahedronGeometry(r).scale(1, 0.12, 0.3)), glow(0xd9dde2, 1, false));
        const cross = new Mesh(geo(`shuri${r}`, () => new OctahedronGeometry(r).scale(1, 0.12, 0.3)), glow(0xd9dde2, 1, false));
        cross.rotation.y = Math.PI / 2;
        this.spinner.add(cross);
        this.root.add(this.spinner);
        add(sphere(Math.round(r * 0.8)), glow(colors.main, 0.3));
        break;
      }
      case 'tornado': {
        // A whirlwind standing on the ground: streaks of air twisting up a funnel that is
        // a little narrower at its foot, no wider than it hits at the top, layers turning at
        // different speeds.
        const w = p.kind === 'skillshot' ? p.width : 180;
        const whirl = new Group();
        const layers: [number, number, number, number, number, number][] = [
          [w, 240, 3, 1.4, 0xb8dcf7, 0.6],
          [w * 0.78, 220, 2, -1.1, 0xeaf6ff, 0.4],
          [w * 0.5, 190, 3, 1.8, 0x8fc4ee, 0.45],
        ];
        for (const [width, height, bands, twist, color, alpha] of layers) {
          const m = new Mesh(geo(`funnel${Math.round(width)}:${height}:${bands}:${twist}`, () => funnel(width, height, bands, twist, alpha)), crescentGlow(color));
          whirl.add(m);
        }
        this.root.add(whirl);
        this.spinner = whirl;
        this.funnels = whirl.children as Mesh[];
        break;
      }
      case 'shock': {
        // Static Orb: a ball of lightning as wide as it hits, a white core in a blue storm,
        // rings of charge whirling round it (the arcs come from the effects layer).
        const w = p.kind === 'skillshot' ? p.width : 120;
        add(sphere(Math.round(w * 0.5)), glow(0x2f6fd6, 0.22, true, false));
        add(sphere(Math.round(w * 0.34)), glow(ARCANE_COLOR, 0.45, true, false));
        add(sphere(Math.round(w * 0.16)), glow(0xc9f1ff, 0.9, true, false));
        add(sphere(Math.round(w * 0.08)), glow(0xffffff, 1, false, false));
        const rings = new Group();
        for (const [rx, rz, k] of [[Math.PI / 2, 0, 1], [0.5, 1.0, 0.86], [-0.5, -1.0, 0.74]] as const) {
          const ring = new Mesh(geo(`shock-ring${Math.round(w * k)}`, () => new TorusGeometry(w * 0.4 * k, 2.2, 6, 40)), glow(0xc9f1ff, 0.8, true, false));
          ring.rotation.set(rx, 0, rz);
          rings.add(ring);
        }
        this.root.add(rings);
        this.spinner = rings;
        break;
      }
      case 'skillshot': {
        const w = p.kind === 'skillshot' ? p.width : 60;
        // A streak: a wide team-colored trail and a hot white core, with a bright head.
        // Its glow reaches out to the hit width, so a graze looks like one.
        add(geo(`ss-h${w}`, () => new CapsuleGeometry(w * 0.45, 70, 4, 10).rotateZ(Math.PI / 2).translate(-35, 0, 0)), glow(colors.main, 0.16));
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
    if (this.spinner) {
      if (this.look === 'bolt') this.spinner.rotation.x += dt * 18;
      else if (this.look === 'arcane') this.spinner.rotation.x += dt * 16;
      else if (this.look === 'shock') {
        this.spinner.rotation.x += dt * 5;
        this.spinner.rotation.y += dt * 9;
      } else if (this.look === 'tornado') {
        // Each layer turns on its own; the whirlwind itself stays upright.
        this.funnels.forEach((f, i) => (f.rotation.y += dt * (12 + i * 5) * (i % 2 ? -1 : 1)));
      } else if (this.look === 'orb') {
        this.spinner.rotation.x += dt * 2.2;
        this.spinner.rotation.y += dt * 4.5;
      }
      else this.spinner.rotation.y += dt * 25;
    }
    this.barrage?.update(dt, height);
    this.age += dt;
    this.waves.forEach((m, i) => {
      const k = 1 + 0.09 * Math.sin(this.age * 34 - i * 1.3);
      m.scale.set(1, 1, k);
    });
  }

  dispose(): void {
    this.barrage?.dispose();
    this.root.removeFromParent();
  }
}
