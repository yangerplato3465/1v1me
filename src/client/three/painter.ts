import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial } from 'three';
import type { Vec } from '../../sim/math';

const SEGMENTS_PER_100 = 10;
const MIN_SEGMENTS = 20;
const MAX_SEGMENTS = 128;

const tint = new Color();

const segmentsFor = (r: number) => Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.ceil((r / 100) * SEGMENTS_PER_100 * 2)));

/**
 * Immediate-mode drawing on the floor: clear() every frame, then add rings, discs, lines and
 * shapes in sim coordinates. Everything lands in one triangle mesh with per-vertex color and
 * alpha, laid just above the ground, so units stand on top of it.
 */
export class GroundPainter {
  readonly mesh: Mesh;
  private readonly geometry = new BufferGeometry();
  private positions = new Float32Array(0);
  private colors = new Float32Array(0);
  private count = 0;

  constructor(height = 2) {
    this.grow(30000);
    const material = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.position.y = height;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  clear(): this {
    this.count = 0;
    return this;
  }

  /** Uploads what was drawn since clear(). Call once per frame, after drawing. */
  flush(): void {
    this.geometry.setDrawRange(0, this.count);
    (this.geometry.attributes.position as BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.color as BufferAttribute).needsUpdate = true;
  }

  /** A circle outline `width` wide, centered on radius `r`. */
  ring(c: Vec, r: number, width: number, color: number, alpha: number): this {
    const n = segmentsFor(r);
    const inner = Math.max(0, r - width / 2);
    const outer = r + width / 2;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p = [
        c.x + c0 * inner, c.y + s0 * inner,
        c.x + c0 * outer, c.y + s0 * outer,
        c.x + c1 * outer, c.y + s1 * outer,
        c.x + c1 * inner, c.y + s1 * inner,
      ];
      this.quad(p, color, alpha);
    }
    return this;
  }

  disc(c: Vec, r: number, color: number, alpha: number): this {
    const n = segmentsFor(r);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      this.tri(c.x, c.y, c.x + Math.cos(a0) * r, c.y + Math.sin(a0) * r, c.x + Math.cos(a1) * r, c.y + Math.sin(a1) * r, color, alpha);
    }
    return this;
  }

  /** A straight stroke from a to b; `round` adds half-disc caps. */
  line(a: Vec, b: Vec, width: number, color: number, alpha: number, round = false): this {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l < 1e-6 || width <= 0) return this;
    const nx = (-dy / l) * (width / 2);
    const ny = (dx / l) * (width / 2);
    this.quad([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny], color, alpha);
    if (round) {
      this.cap(a, width / 2, Math.atan2(dy, dx) + Math.PI, color, alpha);
      this.cap(b, width / 2, Math.atan2(dy, dx), color, alpha);
    }
    return this;
  }

  /** A filled convex polygon. */
  convex(points: Vec[], color: number, alpha: number): this {
    for (let i = 1; i + 1 < points.length; i++) {
      this.tri(points[0].x, points[0].y, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, color, alpha);
    }
    return this;
  }

  /** An outline through the points, closed back to the first. */
  outline(points: Vec[], width: number, color: number, alpha: number): this {
    for (let i = 0; i < points.length; i++) this.line(points[i], points[(i + 1) % points.length], width, color, alpha);
    return this;
  }

  private cap(c: Vec, r: number, facing: number, color: number, alpha: number): void {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a0 = facing - Math.PI / 2 + (i / n) * Math.PI;
      const a1 = facing - Math.PI / 2 + ((i + 1) / n) * Math.PI;
      this.tri(c.x, c.y, c.x + Math.cos(a0) * r, c.y + Math.sin(a0) * r, c.x + Math.cos(a1) * r, c.y + Math.sin(a1) * r, color, alpha);
    }
  }

  private quad(p: number[], color: number, alpha: number): void {
    this.tri(p[0], p[1], p[2], p[3], p[4], p[5], color, alpha);
    this.tri(p[0], p[1], p[4], p[5], p[6], p[7], color, alpha);
  }

  private tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, color: number, alpha: number): void {
    if (alpha <= 0) return;
    if (this.count + 3 > this.positions.length / 3) this.grow(this.positions.length / 3);
    // Theme colors are sRGB hex; Color converts them to the linear space vertex colors use.
    const { r, g, b } = tint.setHex(color);
    const pos = this.positions;
    const col = this.colors;
    const xs = [x0, x1, x2];
    const ys = [y0, y1, y2];
    for (let k = 0; k < 3; k++) {
      const i = this.count++;
      // Sim (x, y) lies on three's XZ plane.
      pos[i * 3] = xs[k];
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = ys[k];
      col[i * 4] = r;
      col[i * 4 + 1] = g;
      col[i * 4 + 2] = b;
      col[i * 4 + 3] = alpha;
    }
  }

  /** Makes room for `more` vertices, keeping what is drawn so far. */
  private grow(more: number): void {
    const size = this.positions.length / 3 + more;
    const positions = new Float32Array(size * 3);
    const colors = new Float32Array(size * 4);
    positions.set(this.positions);
    colors.set(this.colors);
    this.positions = positions;
    this.colors = colors;
    this.geometry.setAttribute('position', new BufferAttribute(positions, 3));
    this.geometry.setAttribute('color', new BufferAttribute(colors, 4));
  }
}
