import {
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  SRGBColorSpace,
  Vector3,
  BoxGeometry,
  ExtrudeGeometry,
  Shape,
  MeshBasicMaterial,
  AdditiveBlending,
  DoubleSide,
  OctahedronGeometry,
  Vector2,
} from 'three';
import { FOUNTAINS, FOUNTAIN_RADIUS, LANE_Y, TURRET_POSITIONS, WORLD_SIZE } from '../../sim/defs';
import type { Vec } from '../../sim/math';
import { ALCOVE_FLOOR, ALCOVE_WALL, BRUSHES, BRUSH_CORNER } from '../../sim/terrain';
import type { Team } from '../../sim/world';
import { teamColor, teamLight } from '../theme';
import { BrushGrass } from './brush';
import { RIVER_BOX, Water, buildRiverPlants, shoreDistance, type Walker } from './river';
import { allUnderFog } from './sightFog';

/** Small deterministic noise, so the scenery looks scattered but never changes. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

const WALL_HEIGHT = 110;
/** The outer wall is between the lane and the camera: only a bank, so it hides nobody's feet. */
const BANK_HEIGHT = 34;
/** The fountain crystal floats this high over the spawn point. */
const CRYSTAL_HEIGHT = 300;
/** How far the jungle and the outer ground reach past the lane. */
const MARGIN = 6000;
/** The painted floor reaches past the back of the alcove. */
const FLOOR_HEIGHT = 2000;
const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;

export interface MapScene {
  readonly root: Group;
  /**
   * Turns the fountain crystals and runs the river and the brush, which `walkers` stir.
   * `brushSeen`: how see-through each patch of brush is, 0 to 1.
   */
  update(dt: number, walkers: readonly Walker[], brushSeen: readonly number[]): void;
}

/** The mid lane: grass between jungle walls, a dirt path, the river across the middle into the alcove, bases and turret platforms. */
export function buildMap(maxAnisotropy: number): MapScene {
  const { width: W, height: H } = WORLD_SIZE;
  const root = new Group();

  // Outer ground, under the jungle and past the bases.
  const outer = new Mesh(new PlaneGeometry(W + MARGIN * 2, H + MARGIN * 2).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x10201a, roughness: 1 }));
  outer.position.set(W / 2, -1, H / 2);
  outer.receiveShadow = true;
  root.add(outer);

  // The lane floor: one painted texture across the whole playable area.
  const texture = new CanvasTexture(paintLane());
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  const lane = new Mesh(new PlaneGeometry(W, FLOOR_HEIGHT).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: texture, roughness: 0.95 }));
  lane.position.set(W / 2, 0, FLOOR_HEIGHT / 2);
  lane.receiveShadow = true;
  root.add(lane);

  const water = new Water();
  const brush = new BrushGrass(hash);
  root.add(water.mesh, brush.root, buildRiverPlants(hash), buildWalls(), buildRocks(), buildTrees());
  const crystals: Mesh[] = [];
  for (const team of ['blue', 'red'] as Team[]) {
    const base = buildBase(team);
    root.add(base.group);
    crystals.push(base.crystal);
  }
  for (const team of ['blue', 'red'] as Team[]) {
    const t = TURRET_POSITIONS[team];
    const plinth = new Mesh(new CylinderGeometry(150, 165, 12, 16), new MeshStandardMaterial({ color: 0x5b6168, roughness: 0.9, flatShading: true }));
    plinth.position.set(t.x, 6, t.y);
    plinth.receiveShadow = true;
    root.add(plinth);
  }

  allUnderFog(root);

  let time = 0;
  return {
    root,
    update(dt, walkers, brushSeen) {
      time += dt;
      water.update(dt, walkers);
      brush.update(dt, walkers, brushSeen);
      for (const c of crystals) {
        c.rotation.y += dt * 0.6;
        c.position.y = CRYSTAL_HEIGHT + Math.sin(time * 1.2) * 10;
      }
    },
  };
}

/** Paints the lane floor: grass with variation, the worn path, the river, and stone around the bases. */
function paintLane(): HTMLCanvasElement {
  const W = WORLD_SIZE.width;
  const H = FLOOR_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = Math.round((4096 * H) / W);
  const ctx = canvas.getContext('2d')!;
  const s = canvas.width / W;
  ctx.scale(s, s);

  ctx.fillStyle = '#2e5a37';
  ctx.fillRect(0, 0, W, H);
  // Patches of lighter and darker grass.
  for (let i = 0; i < 900; i++) {
    const x = hash(i * 3.1) * W;
    const y = hash(i * 7.7) * H;
    const r = 30 + hash(i * 1.3) * 140;
    ctx.fillStyle = hash(i * 5.5) > 0.5 ? 'rgba(70, 120, 66, 0.22)' : 'rgba(20, 50, 28, 0.25)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + hash(i) * 0.5), hash(i * 9.9) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Blades of grass.
  for (let i = 0; i < 6000; i++) {
    const x = hash(i * 0.37 + 11) * W;
    const y = hash(i * 0.91 + 3) * H;
    ctx.strokeStyle = hash(i * 0.13) > 0.5 ? 'rgba(120, 170, 100, 0.25)' : 'rgba(15, 40, 20, 0.3)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (hash(i * 0.7) - 0.5) * 18, y - 14);
    ctx.stroke();
  }

  // The worn path minions walk, soft at the edges.
  ctx.save();
  ctx.filter = `blur(${Math.round(60 * s)}px)`;
  ctx.fillStyle = 'rgba(138, 115, 80, 0.55)';
  roundRect(ctx, -200, LANE_Y - 300, W + 400, 600, 300);
  ctx.fill();
  ctx.filter = `blur(${Math.round(30 * s)}px)`;
  ctx.fillStyle = 'rgba(160, 134, 92, 0.4)';
  roundRect(ctx, -200, LANE_Y - 180, W + 400, 360, 180);
  ctx.fill();
  ctx.restore();
  // Pebbles in the dirt.
  for (let i = 0; i < 700; i++) {
    const x = hash(i * 2.3 + 5) * W;
    const y = LANE_Y + (hash(i * 4.1) - 0.5) * 520;
    ctx.fillStyle = hash(i * 6.6) > 0.5 ? 'rgba(90, 75, 55, 0.5)' : 'rgba(190, 170, 130, 0.35)';
    ctx.beginPath();
    ctx.arc(x, y, 4 + hash(i) * 8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dark, trodden ground under the brush.
  ctx.save();
  ctx.filter = `blur(${Math.round(16 * s)}px)`;
  ctx.fillStyle = 'rgba(14, 34, 18, 0.8)';
  for (const b of BRUSHES) {
    roundRect(ctx, b.x - b.width / 2, b.y - b.height / 2 - 20, b.width, b.height + 20, BRUSH_CORNER);
    ctx.fill();
  }
  ctx.restore();

  paintAlcove(ctx, s);
  paintRiverbed(ctx);

  // Stone plazas around the fountains, and team tints.
  for (const team of ['blue', 'red'] as Team[]) {
    const f = FOUNTAINS[team];
    ctx.fillStyle = '#5a616b';
    ctx.beginPath();
    ctx.arc(f.x, f.y, FOUNTAIN_RADIUS + 160, 0, Math.PI * 2);
    ctx.fill();
    // Flagstones.
    ctx.strokeStyle = 'rgba(30, 34, 40, 0.45)';
    ctx.lineWidth = 6;
    for (let ring = 120; ring < FOUNTAIN_RADIUS + 160; ring += 130) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, ring, 0, Math.PI * 2);
      ctx.stroke();
      const n = Math.round(ring / 45);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ring;
        ctx.beginPath();
        ctx.moveTo(f.x + Math.cos(a) * ring, f.y + Math.sin(a) * ring);
        ctx.lineTo(f.x + Math.cos(a) * (ring + 130), f.y + Math.sin(a) * (ring + 130));
        ctx.stroke();
      }
    }
    const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, FOUNTAIN_RADIUS + 400);
    grad.addColorStop(0, `${css(teamColor(team))}33`);
    grad.addColorStop(1, `${css(teamColor(team))}00`);
    ctx.fillStyle = grad;
    ctx.fillRect(f.x - 1200, 0, 2400, H);
  }
  return canvas;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function poly(ctx: CanvasRenderingContext2D, pts: readonly Vec[]): void {
  ctx.beginPath();
  for (const p of pts) ctx.lineTo(p.x, p.y);
}

/** The alcove's floor: trodden earth on both sides of the pool, and shade along its wall. */
function paintAlcove(ctx: CanvasRenderingContext2D, s: number): void {
  const { width: W, height: H } = WORLD_SIZE;
  ctx.save();
  ctx.filter = `blur(${Math.round(45 * s)}px)`;
  ctx.fillStyle = 'rgba(150, 126, 86, 0.5)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(W / 2 + side * 350, H + 60, 90, 260, side * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.filter = `blur(${Math.round(26 * s)}px)`;
  ctx.strokeStyle = 'rgba(8, 22, 14, 0.75)';
  ctx.lineWidth = 90;
  poly(ctx, ALCOVE_WALL);
  ctx.stroke();
  ctx.restore();
  // Fallen leaves and small flowers in the grass.
  const colors = ['#d9c45a', '#e6e2d2', '#c98a4a', '#7fae58'];
  for (let i = 0; i < 260; i++) {
    const x = W / 2 + (hash(i * 1.9 + 7) - 0.5) * 960;
    const y = H - 120 + hash(i * 3.3 + 2) * 560;
    if (shoreDistance(x, y) > -30) continue;
    ctx.fillStyle = `${colors[i % colors.length]}aa`;
    ctx.beginPath();
    ctx.ellipse(x, y, 5, 3, hash(i) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** What shows through the water and around it: sand and mud on the banks, a dark bed with stones on it. */
function paintRiverbed(ctx: CanvasRenderingContext2D): void {
  const { x0, x1, y0, y1 } = RIVER_BOX;
  const step = 2;
  const bed = document.createElement('canvas');
  bed.width = (x1 - x0) / step;
  bed.height = (y1 - y0) / step;
  const paint = bed.getContext('2d')!;
  const image = paint.createImageData(bed.width, bed.height);
  // [shore distance, r, g, b, opacity]
  const stops = [
    [-95, 74, 66, 44, 0],
    [-45, 92, 80, 54, 0.6],
    [-12, 140, 122, 84, 0.95],
    [2, 98, 88, 62, 1],
    [40, 62, 78, 62, 1],
    [160, 22, 48, 52, 1],
  ];
  for (let j = 0; j < bed.height; j++) {
    for (let i = 0; i < bed.width; i++) {
      const grain = hash(i * 0.7 + j * 131.3);
      const d = shoreDistance(x0 + i * step, y0 + j * step) + (grain - 0.5) * 14;
      let k = 1;
      while (k < stops.length - 1 && d > stops[k][0]) k++;
      const [a, b] = [stops[k - 1], stops[k]];
      const t = Math.min(1, Math.max(0, (d - a[0]) / (b[0] - a[0])));
      const at = (j * bed.width + i) * 4;
      for (let c = 0; c < 3; c++) image.data[at + c] = (a[c + 1] + (b[c + 1] - a[c + 1]) * t) * (0.94 + grain * 0.12);
      image.data[at + 3] = (a[4] + (b[4] - a[4]) * t) * 255;
    }
  }
  paint.putImageData(image, 0, 0);
  ctx.drawImage(bed, x0, y0, x1 - x0, y1 - y0);
  // Stones: pale ones on the banks, mossy ones under water.
  for (let i = 0; i < 520; i++) {
    const x = x0 + hash(i * 2.7 + 1) * (x1 - x0);
    const y = y0 + hash(i * 5.9 + 4) * (y1 - y0);
    const d = shoreDistance(x, y);
    if (d < -50 || d > 130) continue;
    const r = 5 + hash(i * 1.1) * (d > 0 ? 17 : 9);
    const tone = hash(i * 8.3);
    ctx.fillStyle = 'rgba(14, 26, 24, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 4, r, r * 0.75, tone * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = d > 0 ? `rgb(${78 + tone * 40}, ${98 + tone * 36}, ${84 + tone * 30})` : `rgb(${128 + tone * 46}, ${120 + tone * 40}, ${98 + tone * 34})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.75, tone * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Jungle walls: raised ground along both sides of the lane, with the alcove cut into one, and behind each base. */
function buildWalls(): Group {
  const { width: W, height: H } = WORLD_SIZE;
  const group = new Group();
  const material = new MeshStandardMaterial({ color: 0x1d3324, roughness: 1, flatShading: true });
  const slabs: [number, number, number, number][] = [
    // x, z, width, depth
    [W / 2, -MARGIN / 2, W + MARGIN * 2, MARGIN],
    [-MARGIN / 2, H / 2, MARGIN, H],
    [W + MARGIN / 2, H / 2, MARGIN, H],
  ];
  for (const [x, z, w, d] of slabs) {
    const wall = new Mesh(new BoxGeometry(w, WALL_HEIGHT, d), material);
    wall.position.set(x, WALL_HEIGHT / 2, z);
    wall.receiveShadow = true;
    group.add(wall);
  }
  const corners = [{ x: -MARGIN, y: H }, ...ALCOVE_WALL, { x: W + MARGIN, y: H }, { x: W + MARGIN, y: H + MARGIN }, { x: -MARGIN, y: H + MARGIN }];
  const outline = new Shape(corners.map((p) => new Vector2(p.x, p.y)));
  // Drawn on the floor (x, z) and pulled up from it.
  const outer = new Mesh(new ExtrudeGeometry(outline, { depth: BANK_HEIGHT, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, BANK_HEIGHT, 0), material);
  outer.receiveShadow = true;
  group.add(outer);
  return group;
}

/** Whether something this tall, seen from the camera, would hide part of the alcove's floor. */
function hidesAlcove(x: number, z: number, height: number): boolean {
  // The camera looks up the map's diagonal at 56 degrees, so it hides this much ground behind it.
  const reach = height / Math.tan((56 * Math.PI) / 180) / Math.SQRT2;
  for (let k = 0; k <= 1; k += 0.1) {
    const p = { x: x + reach * k, y: z - reach * k };
    const inside = ALCOVE_FLOOR.every((a, i) => {
      const b = ALCOVE_FLOOR[(i + 1) % ALCOVE_FLOOR.length];
      return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) <= 0;
    });
    if (inside) return true;
  }
  return false;
}

/** Boulders along the foot of the walls, to break up their straight edges. */
function buildRocks(): InstancedMesh {
  const { width: W, height: H } = WORLD_SIZE;
  const spots: { x: number; z: number; s: number }[] = [];
  for (let x = -400; x < W + 400; x += 85) {
    const i = x * 0.013 + 0.5;
    spots.push({ x: x + (hash(i) - 0.5) * 60, z: -10 + hash(i + 0.3) * 40, s: 45 + hash(i + 0.7) * 55 });
  }
  // Small ones on the sides toward the camera, where big ones would hide who stands behind them.
  for (let x = -400; x < W + 400; x += 50) {
    if (x > ALCOVE_WALL[0].x - 20 && x < ALCOVE_WALL[ALCOVE_WALL.length - 1].x + 20) continue;
    const i = x * 0.013;
    spots.push({ x: x + (hash(i) - 0.5) * 36, z: H + 8 + hash(i + 0.3) * 22, s: 26 + hash(i + 0.7) * 24 });
  }
  // Around the alcove.
  ALCOVE_WALL.slice(1).forEach((b, n) => {
    const a = ALCOVE_WALL[n];
    const near = n < 3;
    const count = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / (near ? 44 : 68));
    for (let k = 0; k < count; k++) {
      const i = n * 31 + k * 1.7;
      const t = (k + 0.5) / count;
      spots.push({ x: a.x + (b.x - a.x) * t + (hash(i) - 0.5) * 30, z: a.y + (b.y - a.y) * t + 8 + hash(i + 0.3) * 18, s: (near ? 24 : 46) + hash(i + 0.7) * (near ? 18 : 44) });
    }
  });
  for (let z = -100; z < H + 100; z += 85) {
    for (const left of [true, false]) {
      const i = z * 0.017 + (left ? 0.2 : 0.9);
      spots.push({ x: left ? -10 + hash(i) * 30 : W + 10 - hash(i) * 30, z, s: 45 + hash(i + 0.7) * 55 });
    }
  }
  const mesh = new InstancedMesh(new DodecahedronGeometry(1, 0), new MeshStandardMaterial({ color: 0x4b5248, roughness: 1, flatShading: true }), spots.length);
  const m = new Matrix4();
  const q = new Quaternion();
  spots.forEach((sp, i) => {
    q.setFromAxisAngle(new Vector3(hash(i) - 0.5, 1, hash(i + 1) - 0.5).normalize(), hash(i + 2) * Math.PI);
    m.compose(new Vector3(sp.x, sp.s * 0.4, sp.z), q, new Vector3(sp.s, sp.s * (0.8 + hash(i + 3) * 0.6), sp.s));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Trees on the jungle walls: trunks with two stacked cones of foliage, in a few greens. */
function buildTrees(): Group {
  const { width: W, height: H } = WORLD_SIZE;
  const spots: { x: number; z: number; s: number }[] = [];
  for (let i = 0; i < 420; i++) {
    const top = i % 2 === 0;
    const x = -900 + hash(i) * (W + 1800);
    const depth = 60 + hash(i + 0.5) * 900;
    const s = 0.8 + hash(i + 0.25) * 0.7;
    if (!top && hidesAlcove(x, H + depth, BANK_HEIGHT + 310 * s)) continue;
    spots.push({ x, z: top ? -depth : H + depth, s });
  }
  for (let i = 0; i < 80; i++) {
    const left = i % 2 === 0;
    const z = -200 + hash(i + 50) * (H + 400);
    const depth = 80 + hash(i + 50.5) * 700;
    spots.push({ x: left ? -depth : W + depth, z, s: 0.8 + hash(i + 50.25) * 0.7 });
  }
  const group = new Group();
  const trunk = new InstancedMesh(new CylinderGeometry(10, 16, 90, 5).translate(0, 45, 0), new MeshStandardMaterial({ color: 0x4a3626, flatShading: true }), spots.length);
  const lower = new InstancedMesh(new ConeGeometry(95, 170, 7).translate(0, 150, 0), new MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9 }), spots.length);
  const upper = new InstancedMesh(new ConeGeometry(65, 140, 7).translate(0, 240, 0), new MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9 }), spots.length);
  const greens = [0x1f4a2a, 0x245832, 0x183d22, 0x2c6038].map((c) => new Color(c));
  const m = new Matrix4();
  const q = new Quaternion();
  spots.forEach((sp, i) => {
    q.setFromAxisAngle(new Vector3(0, 1, 0), hash(i + 9) * Math.PI * 2);
    m.compose(new Vector3(sp.x, sp.z > H ? BANK_HEIGHT : WALL_HEIGHT, sp.z), q, new Vector3(sp.s, sp.s, sp.s));
    trunk.setMatrixAt(i, m);
    lower.setMatrixAt(i, m);
    upper.setMatrixAt(i, m);
    const green = greens[Math.floor(hash(i + 4) * greens.length)];
    lower.setColorAt(i, green);
    upper.setColorAt(i, green.clone().offsetHSL(0, 0, 0.04));
  });
  for (const mesh of [trunk, lower, upper]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** A base: stone dais under the fountain, a glowing ring where it heals, and a floating crystal. */
function buildBase(team: Team): { group: Group; crystal: Mesh } {
  const f = FOUNTAINS[team];
  const group = new Group();
  group.position.set(f.x, 0, f.y);
  const stone = new MeshStandardMaterial({ color: 0x6a717b, roughness: 0.9, flatShading: true });
  // Low enough to stand on: champions spawn at its center.
  const dais = new Mesh(new CylinderGeometry(220, 240, 6, 24), stone);
  dais.position.y = 3;
  dais.receiveShadow = true;
  dais.castShadow = true;
  // The healing ring, flat on the floor.
  const ring = new Mesh(
    new RingGeometry(FOUNTAIN_RADIUS - 8, FOUNTAIN_RADIUS + 8, 96).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: teamColor(team), transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
  );
  ring.position.y = 2;
  const glow = new Mesh(
    new RingGeometry(0, 200, 48).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: teamLight(team), transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false }),
  );
  glow.position.y = 7;
  const crystal = new Mesh(
    new OctahedronGeometry(55).scale(1, 1.8, 1),
    new MeshStandardMaterial({ color: teamLight(team), emissive: teamColor(team), emissiveIntensity: 1.2, roughness: 0.2, flatShading: true }),
  );
  crystal.position.y = CRYSTAL_HEIGHT;
  crystal.castShadow = true;
  // Pillars standing on the healing ring.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pillar = new Mesh(new CylinderGeometry(22, 30, 160, 6), stone);
    pillar.position.set(Math.cos(a) * (FOUNTAIN_RADIUS + 40), 80, Math.sin(a) * (FOUNTAIN_RADIUS + 40));
    pillar.castShadow = true;
    group.add(pillar);
  }
  group.add(dais, ring, glow, crystal);
  return { group, crystal };
}
