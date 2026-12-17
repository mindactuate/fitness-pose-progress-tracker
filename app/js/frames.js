// Einzelbilder aus Video oder Foto übernehmen: in voller Auflösung als JPEG,
// mit Vorschaubild, Körperpunkten und Pose-Fingerabdruck.

import { drawScaled, canvasToJpeg, makeCanvas } from './util.js';
import { detect, descriptor, alignPoints, pointVisibility, viewOf, guessPoints, sharpness } from './detect.js';
import { video, seek, frameTime } from './video.js';
import { THUMB_W } from './store.js';
import { findChestPoints } from './skin.js';
import { ordered } from './align.js';

/** Bildgrößen: gespeichertes Bild, Erkennung, Schärfesuche */
const FULL_W = 1440;
const DETECT_W = 960;
const SEARCH_W = 480;

const searchCanvas = makeCanvas(1, 1);
const detectCanvas = makeCanvas(1, 1);

/**
 * Punkte neu erkennen, z. B. in einem gespeicherten Bild: {pts, pv, view} in den Pixeln des
 * Bildes, oder null ohne erkannte Person.
 */
export async function pointsOf(im) {
  let lm = null;
  try {
    lm = await detect(drawScaled(im, DETECT_W, detectCanvas));
  } catch {}
  if (!lm) return null;
  const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height;
  return withChest(im, { pts: alignPoints(lm, W, H), pv: pointVisibility(lm), view: viewOf(lm) });
}

/**
 * Von vorne: Brustwarzen und Bauchnabel im Bild suchen (skin.js) und eintragen. Nicht sicher
 * gefundene Punkte bekommen Sichtbarkeit 0 und zählen erst, wenn du sie im Editor setzt.
 */
export function withChest(src, r) {
  if (r.view !== 'front') return r;
  let c = null;
  try {
    c = findChestPoints(src, ordered(r.pts));
  } catch {}
  if (!c) return r;
  return { ...r, pts: { ...r.pts, ...c.pts }, pv: { ...r.pv, ...c.pv } };
}

/** Kandidat aus einem Bild-, Video- oder Canvas-Element. */
export async function candidateFrom(src, t = null) {
  const full = drawScaled(src, FULL_W);
  const W = full.width, H = full.height;
  let lm = null;
  try {
    lm = await detect(drawScaled(src, DETECT_W, detectCanvas));
  } catch {}
  const chest = lm ? withChest(full, { pts: alignPoints(lm, W, H), pv: pointVisibility(lm), view: viewOf(lm) }) : null;
  const blob = await canvasToJpeg(full);
  const thumb = drawScaled(full, THUMB_W).toDataURL('image/jpeg', 0.8);
  full.width = full.height = 1; // Speicher sofort freigeben (iOS)
  return {
    t, blob, thumb, W, H, lm,
    d: lm ? descriptor(lm) : null,
    pts: chest ? chest.pts : guessPoints(W, H),
    pv: chest ? chest.pv : null,
    view: chest ? chest.view : null,
  };
}

/**
 * Bild an Sekunde `t` aus dem Video übernehmen. Mit `searchSharpest` wird unter den
 * Videobildern ±2 um `t` (bei der echten Bildrate des Videos) das schärfste genommen.
 */
export async function captureFrame(t, duration, searchSharpest) {
  let best = t;
  if (searchSharpest) {
    let bestSharp = -1;
    for (const k of [-2, -1, 0, 1, 2]) {
      const tt = Math.max(0, Math.min(duration - 0.01, frameTime(t, k)));
      await seek(tt);
      const s = sharpness(drawScaled(video, SEARCH_W, searchCanvas));
      if (s > bestSharp) {
        bestSharp = s;
        best = tt;
      }
    }
  }
  await seek(best);
  return candidateFrom(video, best);
}
