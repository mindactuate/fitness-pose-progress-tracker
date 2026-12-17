// Synchroner Zoom im Vergleichsbild: Alle Termine liegen im selben Bezugsrahmen der Referenz,
// deshalb vergrößert ein Zoom jede Ansicht an derselben Körperstelle.
//
// Doppelt tippen (oder doppelt klicken) vergrößert die Stelle, nochmal doppelt tippen zeigt
// wieder alles. Vergrößert: mit einem Finger ziehen verschiebt, mit zwei Fingern zoomen,
// am Rechner zusätzlich das Mausrad.

import { PANEL } from './align.js';

const MAX = 6, STEP = 2.5;

/**
 * Zoom an der Canvas `cv` anbringen. getView() liefert das letzte view aus align.render,
 * onChange(state) zeichnet neu. Zustand: {mag, center} (center in Bildpunkten der Referenz).
 * Optionen: rotated() = Canvas ist per CSS um 90° im Uhrzeigersinn gedreht (Vollbild hochkant),
 * scroll = Seite darf über der nicht vergrößerten Canvas scrollen.
 */
export function attachZoom(cv, getView, onChange, { rotated = () => false, scroll = true } = {}) {
  const st = { mag: 1, center: null };
  const pointers = new Map();
  let lastTap = null, pinch = null, pan = null, lastTapToggle = 0;

  const set = (mag, center) => {
    st.mag = Math.min(MAX, Math.max(1, mag));
    st.center = st.mag > 1.01 ? center : null;
    if (!st.center) st.mag = 1;
    cv.style.touchAction = st.mag > 1 || !scroll ? 'none' : 'pan-y';
    cv.classList.toggle('zoomed', st.mag > 1);
    onChange(st);
  };

  /** Bildschirmpunkt → Punkt in der Canvas (Canvas-Pixel), auch wenn sie gedreht ist. */
  const local = (clientX, clientY) => {
    const r = cv.getBoundingClientRect();
    if (rotated()) {
      const sx = cv.width / r.height;
      return [(clientY - r.top) * sx, (r.right - clientX) * sx];
    }
    const sx = cv.width / r.width;
    return [(clientX - r.left) * sx, (clientY - r.top) * sx];
  };

  /** Bildschirmpunkt → Punkt in der Referenz (Bildpunkte). */
  const toRef = (clientX, clientY) => {
    const v = getView();
    if (!v) return null;
    const [px, py] = local(clientX, clientY);
    const col = Math.min(v.cols - 1, Math.max(0, Math.floor(px / (PANEL.PW + PANEL.GAP))));
    const row = Math.max(0, Math.floor(py / (PANEL.PH + PANEL.TOP + PANEL.GAP)));
    const lx = px - col * (PANEL.PW + PANEL.GAP), ly = py - row * (PANEL.PH + PANEL.TOP + PANEL.GAP) - PANEL.TOP;
    return { p: [v.x0 + lx / v.K, v.y0 + ly / v.K], v };
  };

  /** Um den Faktor f vergrößern, der Punkt p bleibt an seiner Stelle. */
  const zoomAt = (p, f, v) => {
    const mag = Math.min(MAX, Math.max(1, st.mag * f)), g = mag / st.mag;
    const c = v.center;
    set(mag, [p[0] + (c[0] - p[0]) / g, p[1] + (c[1] - p[1]) / g]);
  };

  const toggleAt = (clientX, clientY) => {
    const q = toRef(clientX, clientY);
    if (!q) return;
    if (st.mag > 1) set(1, null);
    else zoomAt(q.p, STEP, q.v);
  };

  cv.style.touchAction = scroll ? 'pan-y' : 'none';
  cv.addEventListener('dblclick', (e) => {
    e.preventDefault();
    // Manche Handy-Browser schicken nach dem Doppeltippen zusätzlich dblclick: nicht doppelt umschalten
    if (performance.now() - lastTapToggle < 600) return;
    toggleAt(e.clientX, e.clientY);
  });
  cv.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (e.pointerType !== 'mouse') {
      // Doppeltippen erkennen (dblclick kommt auf Touch-Geräten nicht zuverlässig)
      const now = performance.now();
      if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        lastTap = null;
        lastTapToggle = now;
        toggleAt(e.clientX, e.clientY);
        return;
      }
      lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
    if (st.mag <= 1) return;
    cv.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mag: st.mag };
      pan = null;
    } else pan = local(e.clientX, e.clientY);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (st.mag <= 1) return;
    const v = getView();
    if (!v) return;
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const q = toRef((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const f = (pinch.mag * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d / st.mag;
      if (q) zoomAt(q.p, f, v);
    } else if (pan) {
      const now = local(e.clientX, e.clientY);
      const dx = (now[0] - pan[0]) / v.K, dy = (now[1] - pan[1]) / v.K;
      pan = now;
      set(st.mag, [v.center[0] - dx, v.center[1] - dy]);
    }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) pan = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener(
    'wheel',
    (e) => {
      // Nur vergrößert (oder mit Strg/Trackpad-Geste), sonst scrollt die Seite normal
      if (st.mag <= 1 && !e.ctrlKey && scroll) return;
      e.preventDefault();
      const q = toRef(e.clientX, e.clientY);
      if (q) zoomAt(q.p, Math.exp(-e.deltaY * 0.002), q.v);
    },
    { passive: false },
  );

  return { state: st, reset: () => st.mag > 1 && set(1, null) };
}
