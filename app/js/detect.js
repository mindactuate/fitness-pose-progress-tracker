// Posenerkennung mit MediaPipe Tasks (PoseLandmarker) und die Mathematik rund um Körperpunkte.
//
// MediaPipe liefert 33 Punkte (x, y relativ zur Bildgröße, dazu visibility). Wichtig hier:
//   0 Nase · 11/12 Schultern · 13/14 Ellbogen · 15/16 Handgelenke
//   23/24 Hüfte · 25/26 Knie · 27/28 Knöchel

import { mid, makeCanvas } from './util.js';
import { stats } from './stats.js';

const LIB = '../mp/tasks-vision-1.4.0/';
const MODEL = new URL('../mp/pose_landmarker_full.task', import.meta.url).href;

let landmarker = null;
/** 'GPU' oder 'CPU', je nachdem, was auf diesem Gerät schneller ist */
export let backend = '';

export const isReady = () => !!landmarker;

/**
 * Lädt MediaPipe und das Modell. Probiert die Grafikkarte; ist sie langsam oder fehlt sie,
 * wird zusätzlich die CPU gemessen und die schnellere Variante behalten.
 * Gibt false zurück, wenn nichts davon klappt (App geht dann ohne Erkennung).
 */
export async function initPose() {
  const t0 = performance.now();
  const info = (stats.init = { loadMs: null, gpuMs: null, cpuMs: null, gpuError: null, cpuError: null, chosen: null });
  try {
    const { FilesetResolver, PoseLandmarker } = await import(LIB + 'vision_bundle.mjs');
    const [files, model] = await Promise.all([
      FilesetResolver.forVisionTasks(new URL(LIB + 'wasm', import.meta.url).href),
      fetch(MODEL).then((r) => {
        if (!r.ok) throw new Error('Modell fehlt');
        return r.arrayBuffer();
      }),
    ]);
    const create = (delegate) =>
      PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate },
        runningMode: 'IMAGE',
        numPoses: 1,
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
    info.loadMs = performance.now() - t0;
    let best = null;
    try {
      const gpu = await create('GPU');
      best = { pl: gpu, ms: (info.gpuMs = benchmark(gpu)), name: 'GPU' };
    } catch (err) {
      info.gpuError = String(err?.message || err).slice(0, 120);
    }
    if (!best || best.ms > GPU_FAST_MS) {
      try {
        const cpu = await create('CPU');
        const ms = (info.cpuMs = benchmark(cpu));
        if (!best || ms < best.ms) {
          best?.pl.close();
          best = { pl: cpu, ms, name: 'CPU' };
        } else cpu.close();
      } catch (err) {
        info.cpuError = String(err?.message || err).slice(0, 120);
      }
    }
    if (!best) return false;
    landmarker = best.pl;
    backend = info.chosen = best.name;
    return true;
  } catch (err) {
    console.warn('Posenerkennung nicht verfügbar:', err);
    return false;
  }
}

/** Ist die Grafikkarte so schnell, wird die CPU gar nicht erst gemessen (ms je Bild). */
export const GPU_FAST_MS = 25;

/** Mittlere Dauer einer Erkennung in ms (nach einem Aufwärmlauf). */
function benchmark(pl) {
  const c = makeCanvas(270, 480);
  const x = c.getContext('2d');
  x.fillStyle = '#888';
  x.fillRect(0, 0, 270, 480);
  pl.detect(c);
  const t0 = performance.now();
  for (let i = 0; i < 3; i++) pl.detect(c);
  return (performance.now() - t0) / 3;
}

/** Körperpunkte in einem Bild, Video oder Canvas; null, wenn keine Person erkannt wurde. Synchron. */
export function detectNow(src) {
  if (!landmarker) return null;
  const t = performance.now();
  const lm = landmarker.detect(src).landmarks?.[0] || null;
  stats.detections.n++;
  stats.detections.ms += performance.now() - t;
  return lm;
}

/** Wie detectNow, als Promise (Fehler landen im catch des Aufrufers). */
export async function detect(src) {
  return detectNow(src);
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

/** Gesicht sichtbar? */
export const faceVisible = (lm) => (lm[0].visibility ?? 1) > 0.6;

/**
 * Von vorne oder von hinten? MediaPipe meldet die Nase auch von hinten oft als sichtbar. Dazu
 * kommt die Seitenfolge der Schultern: Von vorne liegt die linke Schulter (11) rechts im Bild, von
 * hinten links. Von vorne nur, wenn beides passt. Nachgeprüft an drei Front- und drei Rückenbildern.
 */
export const viewOf = (lm) => (faceVisible(lm) && lm[11].x >= lm[12].x ? 'front' : 'back');

const toward = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

/**
 * Ausrichtungspunkte in Pixeln: Schultern und Hüfte, dazu geschätzt der rote Punkt am Hals und
 * der Bauchnabel (von vorne ersetzt skin.js die Schätzung durch den gefundenen Nabel).
 * Halsgrube: knapp über der Schultermitte, Richtung Mund. Nacken (von hinten): zwischen
 * Schulter- und Ohrenmitte. MediaPipe kennt beide Stellen nicht direkt; korrigierbar im Editor.
 */
export function alignPoints(lm, W, H) {
  const g = (j) => [lm[j].x * W, lm[j].y * H];
  const P = { ls: g(11), rs: g(12), lh: g(23), rh: g(24) };
  const sm = mid(P.ls, P.rs), hm = mid(P.lh, P.rh);
  P.navel = toward(sm, hm, 0.62);
  P.nose = viewOf(lm) === 'front' ? toward(sm, mid(g(9), g(10)), 0.15) : toward(sm, mid(g(7), g(8)), 0.35);
  return P;
}

/** Sichtbarkeit der Ausrichtungspunkte laut MediaPipe (0–1). Geschätzte Punkte erben sie. */
export function pointVisibility(lm) {
  const v = (j) => Math.round((lm[j].visibility ?? 1) * 100) / 100;
  return {
    nose: Math.min(v(11), v(12)),
    ls: v(11),
    rs: v(12),
    lh: v(23),
    rh: v(24),
    navel: Math.min(v(11), v(12), v(23), v(24)),
  };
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
  if (shoulderWidth < 0.45) return 'Seite';
  if (viewOf(lm) === 'back') return 'Rücken';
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
/** Körperteile von oben nach unten, mit den MediaPipe-Punkten, von denen einer zu sehen sein muss. */
export const BODY_PARTS = [
  ['Kopf', [0, 7, 8]],
  ['Schultern', [11, 12]],
  ['Hüfte', [23, 24]],
  ['Knie', [25, 26]],
  ['Füße', [27, 28]],
];

/** Welche Körperteile im Bild zu sehen sind (Namen aus BODY_PARTS, von oben nach unten). */
export function partsInFrame(lm) {
  const ok = (i) => (lm[i].visibility ?? 1) > 0.5 && lm[i].x > 0.01 && lm[i].x < 0.99 && lm[i].y > 0.01 && lm[i].y < 0.99;
  return BODY_PARTS.filter(([, ids]) => ids.some(ok)).map(([name]) => name);
}

/** Rumpflänge (Schulter- bis Hüftmitte) relativ zur Bildhöhe: wie groß die Person im Bild ist. */
export function torsoInFrame(lm, W, H) {
  const p = (i) => [lm[i].x * W, lm[i].y * H];
  const sm = mid(p(11), p(12)), hm = mid(p(23), p(24));
  return Math.hypot(hm[0] - sm[0], hm[1] - sm[1]) / H;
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
