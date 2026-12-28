import { loadAtlas } from "../search/load.js";
import type { Atlas, SpriteFrame } from "../types/atlas.js";

let cachedAtlas: Atlas | null = null;

// Kick off background atlas load
void loadAtlas()
  .then((atlas) => {
    cachedAtlas = atlas;
  })
  .catch(() => {
    // Atlas load failure should not crash the app
  });

/**
 * The edge of the box every icon is drawn into, in CSS pixels.
 *
 * The atlas does not hold one sprite size, it holds five. 928 frames are 16x16
 * and 924 are 32x32, so drawing every frame at its own size made half the item
 * icons twice the size of the other half. Three frames are worse: two sculk
 * blocks at 300x300 and a zombie horse spawn egg at 160x160, which the wiki
 * serves as full images rather than as cropped icons. At natural size one of
 * those in a suggestion row is taller than the row.
 */
const DISPLAY_SIZE = 16;

/**
 * A short fingerprint of an atlas's layout: its size and every frame it places.
 *
 * `sprites.json` and `sprites.png` are two files that are only right as a pair,
 * but a browser fetches and caches them one at a time -- the HTTP cache, the
 * service worker's cache and the CDN each keep their own copy of each. A map
 * from one build over the sheet from another draws every icon from the wrong
 * place, usually a neighbour: a phone showed Blue Dye as the Bolt armor trim
 * three frames along. Naming the sheet by the layout that points into it makes
 * the URL of a sheet unique to the map that reads it, so no cache can hand a
 * map a sheet it was not built with.
 *
 * FNV-1a over a canonical string, because it needs no async crypto API and the
 * value only has to change when the layout does.
 */
export function atlasFingerprint(atlas: Atlas): string {
  let hash = 0x811c9dc5;
  const feed = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  };
  feed(`${atlas.image}|${atlas.width.toString()}x${atlas.height.toString()}`);
  for (const key of Object.keys(atlas.sprites).sort()) {
    const f = atlas.sprites[key];
    if (!f) continue;
    feed(`|${key}:${f.x.toString()},${f.y.toString()},${f.w.toString()},${f.h.toString()}`);
  }
  return hash.toString(16).padStart(8, "0");
}

const fingerprints = new WeakMap<Atlas, string>();

/** The URL of the sheet `atlas` was built with, versioned by its layout. */
export function atlasImageUrl(atlas: Atlas, base: string): string {
  let fingerprint = fingerprints.get(atlas);
  if (fingerprint === undefined) {
    fingerprint = atlasFingerprint(atlas);
    fingerprints.set(atlas, fingerprint);
  }
  return `${base}data/${atlas.image}?v=${fingerprint}`;
}

/**
 * Creates an element representing an entity icon.
 * If the atlas is available and has the icon key, renders a cropped pixelated sprite.
 *
 * Every frame is fitted into one `DISPLAY_SIZE` box, keeping its aspect ratio,
 * so an icon is the same size everywhere no matter what the wiki served. A
 * frame is only ever scaled down, never up: the seven 1x1 frames draw things
 * that really are invisible, and stretching one pixel over a whole box would
 * invent detail the sprite does not have.
 */
export interface IconOptions {
  /** The box to fit the frame into, in CSS pixels. Defaults to `DISPLAY_SIZE`. */
  size?: number;
  /**
   * Allow a frame smaller than the box to be scaled up, by a whole number only.
   *
   * Off by default, and deliberately so: the seven 1x1 frames draw things that
   * really are invisible, and stretching one pixel over a whole box invents
   * detail the sprite does not have. The HUD shanks are the case it exists for.
   * They are 9x9, which is half the size of every other icon on the page, and
   * doubling them is exactly what the game does at GUI scale 2 -- a whole-number
   * factor over `image-rendering: pixelated` adds no blur and invents nothing.
   */
  allowUpscale?: boolean;
}

export function createIconElement(iconKey?: string, options?: IconOptions): HTMLElement {
  const el = document.createElement("span");
  el.className = "entity-icon";

  if (!iconKey) {
    el.classList.add("is-empty");
    return el;
  }

  el.dataset["icon"] = iconKey;

  const base = import.meta.env.BASE_URL.endsWith("/")
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;

  const applyFrame = (frame: SpriteFrame, atlas: Atlas): void => {
    const imagePath = atlasImageUrl(atlas, base);
    // Scaling the frame means scaling the whole atlas behind it by the same
    // factor, because the frame is a window onto one shared image.
    const box = options?.size ?? DISPLAY_SIZE;
    const fit = box / Math.max(frame.w, frame.h);
    const scale = options?.allowUpscale ? Math.max(1, Math.floor(fit)) : Math.min(1, fit);
    const px = (value: number): string => `${(value * scale).toString()}px`;

    el.style.width = px(frame.w);
    el.style.height = px(frame.h);
    el.style.backgroundImage = `url("${imagePath}")`;
    el.style.backgroundSize = `${px(atlas.width)} ${px(atlas.height)}`;
    el.style.backgroundPosition = `-${px(frame.x)} -${px(frame.y)}`;
    el.style.backgroundRepeat = "no-repeat";
    el.style.display = "inline-block";
    el.classList.add("has-sprite");
  };

  const cachedFrame = cachedAtlas?.sprites[iconKey];
  if (cachedAtlas && cachedFrame) {
    applyFrame(cachedFrame, cachedAtlas);
  } else {
    // Attempt to load atlas if not already cached
    void loadAtlas()
      .then((atlas) => {
        cachedAtlas = atlas;
        const frame = atlas.sprites[iconKey];
        if (frame) {
          applyFrame(frame, atlas);
        }
      })
      .catch(() => {
        // Silently ignore atlas failure
      });
  }

  return el;
}
