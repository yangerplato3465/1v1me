import { Texture } from 'pixi.js';

const cache = new Map<string, Texture | null>();
/** Drawn at twice the size of a HUD slot, for sharp screens. */
const SIZE = 128;

/** An SVG as a Pixi texture, made the first time `key` is asked for. Null until it's ready, or if there is no such icon. */
export function iconTexture(key: string, svg: () => string | null): Texture | null {
  const known = cache.get(key);
  if (known !== undefined) return known;
  cache.set(key, null);
  const source = svg();
  if (!source) return null;
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.getContext('2d')!.drawImage(image, 0, 0, SIZE, SIZE);
    const texture = Texture.from(canvas);
    texture.source.autoGenerateMipmaps = true;
    texture.source.updateMipmaps();
    cache.set(key, texture);
  };
  image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
  return null;
}
