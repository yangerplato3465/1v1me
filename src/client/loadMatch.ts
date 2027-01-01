// Everything Pixi would otherwise download on its own when its first canvas opens. That would be at the
// very end of the loading screen, and fail for a page opened before the site was last updated.
import 'pixi.js/browser';
import { Application } from 'pixi.js';
import { WebGLRenderer } from 'three';
import { pixelRatio } from './graphics';
import { retry, track } from './retry';
import { GLTF_CHAMPIONS, loadModel } from './three/gltfChampion';
import { TURRET_FILE } from './three/turretModel';

/** What the match is drawn on: the 3D world, and over it the HUD, health bars and combat text. */
export interface Canvases {
  gl: WebGLRenderer;
  app: Application;
}

async function openCanvases(low: boolean): Promise<Canvases> {
  const gl = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const app = new Application();
  try {
    gl.setPixelRatio(pixelRatio(low));
    gl.setSize(window.innerWidth, window.innerHeight);
    await app.init({
      backgroundAlpha: 0,
      resizeTo: window,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio, 2),
      skipExtensionImports: true, // imported above
    });
  } catch (err) {
    gl.dispose();
    gl.forceContextLoss();
    throw err;
  }
  return { gl, app };
}

/** Gets a match ready to be played, behind the loading screen: what it can't start without. */
export class MatchLoader {
  private canvases: Promise<Canvases> | null = null;
  private current: { champs: string; result: Promise<Canvases> } | null = null;

  /** `report` gets how much is loaded, in percent: what the loading screen shows, and what the match waits for. */
  constructor(
    private readonly low: boolean,
    private readonly report: (percent: number) => void,
  ) {
    // Champion select downloads the champions for its pictures, but nothing else needs this one before the match.
    loadModel(TURRET_FILE).catch(() => {}); // load() tries again, and tells
  }

  /** Call it as often as you like: only other champions, for another opponent, make it load again. */
  load(champs: readonly string[]): Promise<Canvases> {
    const key = champs.join();
    if (this.current?.champs !== key) this.current = { champs: key, result: this.run(champs) };
    return this.current.result;
  }

  private async run(champs: readonly string[]): Promise<Canvases> {
    const files = new Set([TURRET_FILE, ...champs.flatMap((id) => GLTF_CHAMPIONS[id]?.file ?? [])]);
    this.canvases ??= retry(() => openCanvases(this.low));
    const [canvases] = await track([this.canvases, ...[...files].map((file) => loadModel(file))] as const, this.report);
    return canvases;
  }
}
