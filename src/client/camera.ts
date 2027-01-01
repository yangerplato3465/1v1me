import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { WORLD_SIZE } from '../sim/defs';
import { clamp, normalize, type Vec } from '../sim/math';
import { MAP_BOTTOM } from '../sim/terrain';

/**
 * How the map is turned on screen, the same for both players. The sim's lane runs along +x;
 * turning it 45° puts the blue base bottom-left and the red base top-right, like LoL's mid lane.
 */
export const VIEW_ROTATION = -Math.PI / 4;

/** LoL's camera looks down at about 56° from the horizon, through a narrow lens. */
export const PITCH = MathUtils.degToRad(56);
export const FOV = 40;

/** How far LoL's camera sits from what it looks at, in world units: fully zoomed out, its default, and fully in. */
const MAX_DISTANCE = 2250;
const MIN_DISTANCE = 1000;
/** World units that fit the screen's height at the point the camera looks at, fully zoomed out: about 1640. */
export const VIEW_HEIGHT_UNITS = 2 * MAX_DISTANCE * Math.tan(MathUtils.degToRad(FOV) / 2);
/** Mouse-wheel zoom: how close the camera may come, as a fraction of the default distance. */
export const MIN_ZOOM = MIN_DISTANCE / MAX_DISTANCE;
const ZOOM_STEP = 0.1;

const EDGE_PX = 24;
/** Screen pixels per second for edge and arrow-key panning. */
const PAN_SPEED = 1400;

/** Free-camera input for one frame. */
export interface PanInput {
  mouse: Vec;
  mouseInWindow: boolean;
  /** Arrow keys held, as a screen direction (-1..1 on each axis). */
  keys: Vec;
  /** Screen pixels the view was dragged by since the last frame. */
  drag: Vec;
}

/** On the ground (sim coordinates): the direction that points up the screen, and the one pointing right. */
const FORWARD: Vec = { x: -Math.sin(VIEW_ROTATION), y: -Math.cos(VIEW_ROTATION) };
const RIGHT: Vec = { x: Math.cos(VIEW_ROTATION), y: -Math.sin(VIEW_ROTATION) };

/**
 * LoL's "Per-Side Offset" lock: the view sits this far (as a fraction of the screen height)
 * from your champion toward the enemy base, so you see more of the lane ahead.
 */
export const SIDE_OFFSET = 0.17;

/**
 * The sim plays on a flat 2D ground (x, y). In three.js that ground is the XZ plane:
 * sim (x, y) at height h is three's (x, h, y).
 */
export const toThree = (p: Vec, height = 0, out = new Vector3()): Vector3 => out.set(p.x, height, p.y);

const scratch = new Vector3();

export class Camera {
  /** The ground point the camera looks at, in sim coordinates. */
  x: number;
  y: number;
  /** Mouse-wheel zoom, from MIN_ZOOM (close) to 1 (LoL's default, fully out). */
  zoomLevel = 1;
  /** How much further out the view is pulled than the wheel asks for: 1, or more while channeling artillery. */
  private widen = 1;
  locked = true;
  viewW = 1;
  viewH = 1;
  readonly three = new PerspectiveCamera(FOV, 1, 10, 20000);
  /** World direction toward the enemy base, for the per-side offset; null = centered. */
  private ahead: Vec | null = null;

  constructor(start: Vec) {
    this.x = start.x;
    this.y = start.y;
    this.sync();
  }

  /** Distance from the camera to the point it looks at. */
  get distance(): number {
    return MAX_DISTANCE * this.zoomLevel * this.widen;
  }

  /** Screen pixels per world unit at the point the camera looks at. */
  get pixelsPerUnit(): number {
    return this.viewH / (VIEW_HEIGHT_UNITS * this.zoomLevel * this.widen);
  }

  /** The same at a ground point anywhere in view: less the farther up the screen it is. */
  pixelsPerUnitAt(p: Vec): number {
    const eye = this.three.position;
    const depth = this.three.getWorldDirection(scratch).dot({ x: p.x - eye.x, y: -eye.y, z: p.y - eye.z });
    return (this.pixelsPerUnit * this.distance) / Math.max(depth, 1);
  }

  resize(w: number, h: number): void {
    if (w === this.viewW && h === this.viewH) return;
    this.viewW = w;
    this.viewH = h;
    this.three.aspect = w / h;
    this.three.updateProjectionMatrix();
    this.sync();
  }

  /** Mouse wheel: positive `steps` zooms out, negative zooms in. */
  zoomBy(steps: number): void {
    this.zoomTo(this.zoomLevel + steps * ZOOM_STEP);
  }

  zoomTo(level: number): void {
    this.zoomLevel = clamp(level, MIN_ZOOM, 1);
    this.sync();
  }

  /** Eases the view out to `target` times its usual span, or back to 1. Call every frame. */
  widenTo(target: number, dt: number): void {
    if (Math.abs(this.widen - target) < 1e-3) {
      if (this.widen === target) return;
      this.widen = target;
    } else {
      this.widen += (target - this.widen) * Math.min(1, dt * 5);
    }
    this.sync();
  }

  /**
   * Per-side offset: pass the world direction toward the enemy base to keep the view that
   * way of your champion (bottom-left side looks up-right, top-right side looks down-left),
   * or null to center on it.
   */
  setSideOffset(towardEnemy: Vec | null): void {
    this.ahead = towardEnemy;
  }

  /** Where a world point at `height` above the ground shows on screen, in CSS pixels. */
  worldToScreen(p: Vec, height = 0): Vec {
    const v = toThree(p, height, scratch).project(this.three);
    return { x: ((v.x + 1) / 2) * this.viewW, y: ((1 - v.y) / 2) * this.viewH };
  }

  /** The ground point under a screen point: a ray from the camera through it, onto the floor. */
  screenToWorld(s: Vec): Vec {
    const ndc = scratch.set((s.x / this.viewW) * 2 - 1, 1 - (s.y / this.viewH) * 2, 0.5).unproject(this.three);
    const origin = this.three.position;
    const dir = ndc.sub(origin);
    // The camera always looks down, so every ray on screen reaches the floor; keep it finite anyway.
    const t = origin.y / Math.max(-dir.y, 1e-6);
    return { x: origin.x + dir.x * t, y: origin.z + dir.z * t };
  }

  /** The direction on the ground that looks like `screen` (y down) on screen, normalized: where a thumb pushes. */
  dirToGround(screen: Vec): Vec {
    // As in panScreen: a pixel up the screen covers more ground than one across it.
    const along = -screen.y / Math.sin(PITCH);
    return normalize({ x: RIGHT.x * screen.x + FORWARD.x * along, y: RIGHT.y * screen.x + FORWARD.y * along });
  }

  /** A world direction as it appears on screen at the point the camera looks at, normalized. */
  dirToScreen(v: Vec): Vec {
    const from = this.worldToScreen({ x: this.x, y: this.y });
    const to = this.worldToScreen({ x: this.x + v.x * 100, y: this.y + v.y * 100 });
    const l = Math.hypot(to.x - from.x, to.y - from.y);
    return l > 1e-9 ? { x: (to.x - from.x) / l, y: (to.y - from.y) / l } : { x: 0, y: 0 };
  }

  /**
   * Follows `follow` when given (locked camera, or Space/F1 held). Otherwise it is LoL's free
   * camera: it pans when the mouse touches a screen edge, with the arrow keys, and when the
   * view is dragged.
   */
  update(dt: number, follow: Vec | null, input: PanInput): void {
    if (follow) {
      this.centerOn(follow);
    } else {
      const { mouse, mouseInWindow, keys, drag } = input;
      const edgeX = !mouseInWindow ? 0 : mouse.x < EDGE_PX ? -1 : mouse.x > this.viewW - EDGE_PX ? 1 : 0;
      const edgeY = !mouseInWindow ? 0 : mouse.y < EDGE_PX ? -1 : mouse.y > this.viewH - EDGE_PX ? 1 : 0;
      const dx = clamp(edgeX + keys.x, -1, 1) * PAN_SPEED * dt + drag.x;
      const dy = clamp(edgeY + keys.y, -1, 1) * PAN_SPEED * dt + drag.y;
      this.panScreen(dx, dy);
    }
  }

  /**
   * Moves the view by screen pixels, along the screen's axes (turned relative to the world's).
   * Sideways it is exact; up and down it is measured at the point the camera looks at.
   */
  panScreen(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    const units = 1 / this.pixelsPerUnit;
    // The floor is tilted away from the camera, so a pixel up the screen covers more ground.
    const along = (-dy * units) / Math.sin(PITCH);
    this.moveTo(this.x + RIGHT.x * dx * units + FORWARD.x * along, this.y + RIGHT.y * dx * units + FORWARD.y * along);
  }

  /** Puts a champion where the lock mode wants it: centered, or offset toward the enemy base. */
  centerOn(p: Vec): void {
    this.moveTo(p.x, p.y);
    if (!this.ahead) return;
    // Look past the champion so it shows SIDE_OFFSET of the screen height from the center,
    // toward its own side. Measured on screen, so it holds under perspective.
    const dir = this.dirToScreen(this.ahead);
    const px = SIDE_OFFSET * this.viewH;
    const under = this.screenToWorld({ x: this.viewW / 2 - dir.x * px, y: this.viewH / 2 - dir.y * px });
    this.moveTo(2 * p.x - under.x, 2 * p.y - under.y);
  }

  private moveTo(x: number, y: number): void {
    this.x = clamp(x, 0, WORLD_SIZE.width);
    this.y = clamp(y, 0, MAP_BOTTOM);
    this.sync();
  }

  /** Places the three.js camera: behind and above the look-at point, pitched down at it. */
  private sync(): void {
    const d = this.distance;
    const back = d * Math.cos(PITCH);
    this.three.position.set(this.x - FORWARD.x * back, d * Math.sin(PITCH), this.y - FORWARD.y * back);
    this.three.lookAt(this.x, 0, this.y);
    this.three.updateMatrixWorld();
  }
}
