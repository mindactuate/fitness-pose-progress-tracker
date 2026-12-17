// Gespeicherte Bilder auf den aktuellen Stand der Ausrichtungspunkte bringen.
//
// Stand 2: Kniemitte (kn) dazu, roter Punkt an der Halsgrube bzw. am Nacken statt an der Nase.
// Ältere Einträge kennen das nicht. Die Punkte werden einmalig aus dem gespeicherten Bild neu
// erkannt, alles lokal. Schultern und Hüfte bleiben, wie sie sind (sonst würde sich eine schon
// eingestellte Ausrichtung ändern), ebenso Punkte, die du selbst gesetzt hast.

import { state, loadImage, putEntry } from './store.js';
import { pointsOf } from './frames.js';
import { emit } from './events.js';

export const POINTS_VERSION = 2;

/** Gibt die Zahl der bearbeiteten Einträge zurück. onProgress(i, n) meldet den Fortschritt. */
export async function upgradePoints(onProgress) {
  const todo = state.entries.filter((e) => (e.ptsV || 1) < POINTS_VERSION);
  for (const [i, e] of todo.entries()) {
    onProgress?.(i + 1, todo.length);
    const im = await loadImage(e);
    const found = im ? await pointsOf(im) : null;
    const W = e.W || im?.naturalWidth || 1, H = e.H || im?.naturalHeight || 1;
    if (found) {
      // auf die gespeicherte Bildgröße umrechnen (sollte dieselbe sein)
      const sx = W / (im.naturalWidth || W), sy = H / (im.naturalHeight || H);
      const at = (p) => [p[0] * sx, p[1] * sy];
      e.pts = { ...e.pts, kn: e.moved?.kn ? e.pts.kn : at(found.pts.kn) };
      if (!e.moved?.nose) e.pts.nose = at(found.pts.nose);
      e.pv = { ...found.pv, ...(e.pv || {}), kn: found.pv.kn, nose: found.pv.nose };
      e.view = e.view || found.view;
    } else if (!e.pts.kn) {
      // Keine Person erkannt: Kniemitte grob setzen, zählt erst, wenn du sie im Editor verschiebst
      e.pts = { ...e.pts, kn: [0.5 * W, 0.8 * H] };
      e.pv = { ...(e.pv || {}), kn: 0 };
    }
    e.ptsV = POINTS_VERSION;
    await putEntry(e).catch(() => {});
  }
  if (todo.length) emit('data-changed');
  return todo.length;
}
