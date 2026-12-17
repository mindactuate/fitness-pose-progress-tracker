// Gespeicherte Bilder auf den aktuellen Stand der Ausrichtungspunkte bringen.
//
// Stand 2: roter Punkt an der Halsgrube bzw. am Nacken statt an der Nase.
// Stand 3: von vorne Brustwarzen (nl, nr) und der gefundene Bauchnabel statt des geschätzten.
// Ältere Einträge kennen das nicht. Die Punkte werden einmalig aus dem gespeicherten Bild neu
// erkannt, alles lokal. Schultern und Hüfte bleiben, wie sie sind (sonst würde sich eine schon
// eingestellte Ausrichtung ändern), ebenso Punkte, die du selbst gesetzt hast.

import { state, loadImage, putEntry } from './store.js';
import { pointsOf } from './frames.js';
import { emit } from './events.js';

export const POINTS_VERSION = 3;
const UPDATED = ['nose', 'navel', 'nl', 'nr'];

/** Gibt die Zahl der bearbeiteten Einträge zurück. onProgress(i, n) meldet den Fortschritt. */
export async function upgradePoints(onProgress) {
  const todo = state.entries.filter((e) => (e.ptsV || 1) < POINTS_VERSION);
  for (const [i, e] of todo.entries()) {
    onProgress?.(i + 1, todo.length);
    const im = await loadImage(e);
    const found = im ? await pointsOf(im) : null;
    if (found) {
      const W = e.W || im.naturalWidth, H = e.H || im.naturalHeight;
      // auf die gespeicherte Bildgröße umrechnen (sollte dieselbe sein)
      const sx = W / (im.naturalWidth || W), sy = H / (im.naturalHeight || H);
      e.view = e.view || found.view;
      e.pts = { ...e.pts };
      e.pv = { ...found.pv, ...(e.pv || {}) };
      for (const k of UPDATED) {
        if (!found.pts[k] || e.moved?.[k]) continue;
        e.pts[k] = [found.pts[k][0] * sx, found.pts[k][1] * sy];
        e.pv[k] = found.pv[k];
      }
    }
    e.ptsV = POINTS_VERSION;
    await putEntry(e).catch(() => {});
  }
  if (todo.length) emit('data-changed');
  return todo.length;
}
