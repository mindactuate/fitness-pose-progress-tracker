// Posenerkennung mit MediaPipe Pose und die Mathematik rund um Körperpunkte.
//
// MediaPipe liefert 33 Punkte (x, y relativ zur Bildgröße, dazu visibility). Wichtig hier:
//   0 Nase · 11/12 Schultern · 13/14 Ellbogen · 15/16 Handgelenke
//   23/24 Hüfte · 25/26 Knie · 27/28 Knöchel

import { mid, makeCanvas } from './util.js';

let pose = null;
let resolveResult = null;

export const isReady = () => !!pose;

/** Lädt MediaPipe. Gibt false zurück, wenn das nicht klappt (App geht dann ohne Erkennung). */
export async function initPose() {
  try {
    if (!window.Pose) throw new Error('MediaPipe fehlt');
    const p = new window.Pose({ locateFile: (f) => 'mp/' + f });
    p.setOptions({
      modelComplexity: 1,
      smoothLandmarks: false,
      enableSegmentation: false,
      minDetectionConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
    p.onResults((r) => resolveResult?.(r));
    await p.initialize();
    pose = p;
    return true;
  } catch {
    return false;
  }
}

/** Vergisst den Verlauf (MediaPipe verfolgt die Person sonst von Bild zu Bild weiter). */
export function resetTracking() {
  try {
    pose?.reset();
  } catch {}
}

// MediaPipe verarbeitet immer nur ein Bild. Aufrufe (Scan, Kamera-Prüfung) laufen nacheinander.
let queue = Promise.resolve();

/** Körperpunkte in einem Bild, Video oder Canvas; null, wenn keine Person erkannt wurde. */
export function detect(src) {
  const r = queue.then(() => detectNow(src));
  queue = r.catch(() => {});
  return r;
}

async function detectNow(src) {
  if (!pose) return null;
  const r = await new Promise((resolve, reject) => {
    resolveResult = resolve;
    pose.send({ image: src }).catch(reject);
  });
  return r.poseLandmarks || null;
}

// ---------- Pose-Fingerabdruck

const DESC_POINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26];

/**
 * Fingerabdruck einer Pose: 11 Körperpunkte relativ zur Rumpfmitte, in Rumpflängen,
 * gewichtet mit ihrer Sichtbarkeit. Dazu ein Wert für „Gesicht sichtbar“.
 */
export function descriptor(lm) {
  const xy = (i) => [lm[i].x, lm[i].y];
  const shoulders = mid(xy(11), xy(12));
  const hips = mid(xy(23), xy(24));
  const c = mid(shoulders, hips);
  const torso = Math.hypot(hips[0] - shoulders[0], hips[1] - shoulders[1]) || 1;
  const v = [];
  for (const i of DESC_POINTS) {
    const p = lm[i];
    const w = Math.min(1, (p.visibility ?? 1) * 1.4);
    v.push(((p.x - c[0]) / torso) * w, ((p.y - c[1]) / torso) * w);
  }
  v.push((lm[0].visibility ?? 1) > 0.6 ? 0.6 : 0);
  return v;
}

/** Abstand zweier Fingerabdrücke (quadratisches Mittel). */
export function distance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s / a.length);
}

/** Kleinster Abstand von `d` zu den Beispielen einer Pose (Infinity ohne Beispiele). */
export function distanceToExamples(d, examples) {
  let best = Infinity;
  for (const e of examples) if (e.desc.length === d.length) best = Math.min(best, distance(d, e.desc));
  return best;
}

// ---------- Punkte für die Ausrichtung

/** Ausrichtungspunkte in Pixeln. Der Bauchnabel wird aus Schultern und Hüfte geschätzt. */
export function alignPoints(lm, W, H) {
  const g = (j) => [lm[j].x * W, lm[j].y * H];
  const P = { nose: g(0), ls: g(11), rs: g(12), lh: g(23), rh: g(24) };
  const sm = mid(P.ls, P.rs), hm = mid(P.lh, P.rh);
  P.navel = [sm[0] + (hm[0] - sm[0]) * 0.62, sm[1] + (hm[1] - sm[1]) * 0.62];
  return P;
}

/** Grobe Startpunkte, wenn keine Person erkannt wurde (von Hand im Editor korrigierbar). */
export function guessPoints(W, H) {
  return {
    nose: [0.5 * W, 0.2 * H],
    ls: [0.36 * W, 0.34 * H],
    rs: [0.64 * W, 0.34 * H],
    lh: [0.4 * W, 0.62 * H],
    rh: [0.6 * W, 0.62 * H],
    navel: [0.5 * W, 0.54 * H],
  };
}

/** Grobe Regeln für den allerersten Vorschlag, solange es noch keine gespeicherten Beispiele gibt. */
export function ruleGuess(lm) {
  const P = (i) => lm[i];
  const sm = mid([P(11).x, P(11).y], [P(12).x, P(12).y]);
  const hm = mid([P(23).x, P(23).y], [P(24).x, P(24).y]);
  const torso = Math.hypot(hm[0] - sm[0], hm[1] - sm[1]) || 1;
  const shoulderWidth = Math.abs(P(11).x - P(12).x) / torso;
  const faceVisible = P(0).visibility > 0.6;
  if (shoulderWidth < 0.45) return 'Seite';
  if (!faceVisible) return 'Rücken';
  const angle = (a, b, c) => {
    const v1 = [P(a).x - P(b).x, P(a).y - P(b).y], v2 = [P(c).x - P(b).x, P(c).y - P(b).y];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
    return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  };
  const armsBent = angle(11, 13, 15) < 150 && angle(12, 14, 16) < 150;
  const handsUp = P(15).y < P(13).y && P(16).y < P(14).y;
  return armsBent || handsUp ? 'Vorne angespannt' : 'Vorne locker';
}

/** Kopf und Füße im Bild? Für die Live-Prüfung bei der Aufnahme. */
export function missingBodyParts(lm) {
  const visible = (i) => (lm[i].visibility ?? 1) > 0.5;
  const inside = (i) => lm[i].x > 0.01 && lm[i].x < 0.99 && lm[i].y > 0.01 && lm[i].y < 0.99;
  const missing = [];
  if (!(visible(0) && inside(0))) missing.push('Kopf');
  if (!((visible(27) && inside(27)) || (visible(28) && inside(28)))) missing.push('Füße');
  return missing;
}

// ---------- Schärfe

const sharpCanvas = makeCanvas(1, 1);
const sharpCtx = sharpCanvas.getContext('2d', { willReadFrequently: true });

/** Bildschärfe als Varianz des Laplace-Filters auf einer kleinen Graustufen-Kopie. */
export function sharpness(src, w = 140) {
  const sw = src.width || src.videoWidth, sh = src.height || src.videoHeight;
  const h = Math.round((w * sh) / sw);
  sharpCanvas.width = w;
  sharpCanvas.height = h;
  sharpCtx.drawImage(src, 0, 0, w, h);
  const d = sharpCtx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      s += l;
      s2 += l * l;
      n++;
    }
  }
  return s2 / n - (s / n) ** 2;
}
