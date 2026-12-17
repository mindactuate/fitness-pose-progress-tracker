// Ausrichtung zweier Bilder und Zeichnen des Vergleichsbildes.
//
// Jedes Bild wird mit einer Ähnlichkeitstransformation (Skalierung, Verschiebung, optional
// Drehung) auf das Referenzbild gelegt. Die Transformation wird nach kleinsten Quadraten über
// die gewählten Punkte bestimmt; dazu kommt die manuelle Feinkorrektur (adj). Der Körper selbst
// wird dabei nicht verzerrt.
//
// Matrizen im Canvas-Format [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f

import { mid, fmtDate } from './util.js';
import { loadImage } from './store.js';

/** Ausrichtungspunkte; `on` = wird für die Ausrichtung benutzt (im Vergleich umschaltbar). */
export const KEYS = [
  { k: 'nose', c: '#e8251a', on: false },
  { k: 'ls', c: '#1f7ae0', on: true },
  { k: 'rs', c: '#1f7ae0', on: true },
  { k: 'navel', c: '#f0a500', on: false },
  { k: 'lh', c: '#16a06a', on: true },
  { k: 'rh', c: '#16a06a', on: true },
];
const isOn = (k) => KEYS.find((K) => K.k === k).on;

const IDENTITY = { m: [1, 0, 0, 1, 0, 0], s: 1, th: 0, tx: 0, ty: 0, rms: 0 };

/**
 * Ähnlichkeitstransformation, die die Punkte A möglichst genau auf B legt.
 * Ergebnis: Matrix m, Skalierung s, Drehung th (rad), Verschiebung tx/ty, Restfehler rms (px).
 */
export function fit(A, B, rotate) {
  let keys = KEYS.filter((K) => K.on).map((K) => K.k);
  if (keys.length < 2) keys = ['ls', 'rs', 'lh', 'rh'];
  const a = keys.map((k) => A[k]), b = keys.map((k) => B[k]), n = keys.length;
  const ma = [0, 1].map((j) => a.reduce((s, p) => s + p[j], 0) / n);
  const mb = [0, 1].map((j) => b.reduce((s, p) => s + p[j], 0) / n);
  let num = 0, den = 0, aa = 0;
  for (let i = 0; i < n; i++) {
    const ax = a[i][0] - ma[0], ay = a[i][1] - ma[1], bx = b[i][0] - mb[0], by = b[i][1] - mb[1];
    num += ax * by - ay * bx;
    den += ax * bx + ay * by;
    aa += ax * ax + ay * ay;
  }
  let th = 0, s;
  if (rotate) {
    th = Math.atan2(num, den);
    s = Math.hypot(num, den) / (aa || 1);
  } else s = den / (aa || 1);
  const c = Math.cos(th) * s, sn = Math.sin(th) * s;
  const tx = mb[0] - (c * ma[0] - sn * ma[1]), ty = mb[1] - (sn * ma[0] + c * ma[1]);
  let err = 0;
  for (let i = 0; i < n; i++) {
    const px = c * a[i][0] - sn * a[i][1] + tx, py = sn * a[i][0] + c * a[i][1] + ty;
    err += (px - b[i][0]) ** 2 + (py - b[i][1]) ** 2;
  }
  return { m: [c, sn, -sn, c, tx, ty], s, th, tx, ty, rms: Math.sqrt(err / n) };
}

/** Matrixprodukt A·B */
export const mul = (A, B) => [
  A[0] * B[0] + A[2] * B[1],
  A[1] * B[0] + A[3] * B[1],
  A[0] * B[2] + A[2] * B[3],
  A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4],
  A[1] * B[4] + A[3] * B[5] + A[5],
];

/** Bezugsrahmen der Referenz: Schulter- und Hüftmitte, Rumpflänge T, Rumpfmitte C. */
export function frameOf(ref) {
  const B = ref.pts, sm = mid(B.ls, B.rs), hm = mid(B.lh, B.rh);
  const T = Math.max(20, Math.hypot(hm[0] - sm[0], hm[1] - sm[1]));
  return { sm, hm, T, C: mid(sm, hm) };
}

/** Feinkorrektur als Matrix: um die Rumpfmitte skalieren/drehen, in Rumpflängen verschieben. */
function adjustMatrix(e, fr) {
  const a = e.adj || { s: 1, dx: 0, dy: 0, r: 0 };
  const r = (a.r * Math.PI) / 180, A = a.s * Math.cos(r), B = a.s * Math.sin(r), C = fr.C;
  return [A, B, -B, A, C[0] - (A * C[0] - B * C[1]) + a.dx * fr.T, C[1] - (B * C[0] + A * C[1]) + a.dy * fr.T];
}

/** Gesamttransformation eines Eintrags auf die Referenz: {M, F (automatischer Anteil)}. */
export function matrixOf(e, ref, fr, rotate) {
  const F = e === ref ? IDENTITY : fit(e.pts, ref.pts, rotate);
  return { M: mul(adjustMatrix(e, fr), F.m), F };
}

export const hasAdjustment = (e) => !!e.adj && (e.adj.s != 1 || e.adj.dx || e.adj.dy || e.adj.r);

// ---------- Zeichnen

/** Größe eines Bildfeldes im Vergleichsbild (Pixel), Abstand, Höhe der Beschriftung */
const PW = 600, PH = 900, GAP = 12, TOP = 64;

/**
 * Zeichnet das Vergleichsbild.
 *   how: 'grid' (nebeneinander, max. 3 je Zeile) · 'single' · 'blend' (list[0] über list[1])
 *        · 'wipe' (links list[0], rechts list[1])
 *   opts: {zoom (Ausschnitt in % der Rumpflänge), lines, rotate, mix (0–1), labels}
 */
export async function render(cv, list, ref, how, opts) {
  const { zoom = 270, lines = true, rotate = false, mix = 0.5, labels = true } = opts;
  const ims = await Promise.all(list.map(loadImage));
  const fr = frameOf(ref);
  const h = (fr.T * zoom) / 100, w = (h * PW) / PH;
  const x0 = (fr.sm[0] + fr.hm[0]) / 2 - w / 2, y0 = fr.sm[1] - 0.36 * h, K = PH / h;
  const n = list.length;
  const cols = how == 'grid' ? Math.min(n, 3) : 1, rows = how == 'grid' ? Math.ceil(n / 3) : 1;
  const Wd = cols * PW + (cols - 1) * GAP, Hd = rows * (PH + TOP) + (rows - 1) * GAP;
  cv.width = Wd;
  cv.height = Hd;
  const x = cv.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.fillStyle = '#16191c';
  x.fillRect(0, 0, Wd, Hd);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  const mats = list.map((e) => matrixOf(e, ref, fr, rotate));

  const draw = (j, px, py, alpha, clipW = PW) => {
    const im = ims[j];
    if (!im) return;
    x.save();
    x.beginPath();
    x.rect(px, py + TOP, clipW, PH);
    x.clip();
    x.globalAlpha = alpha;
    const view = [K, 0, 0, K, px - K * x0, py + TOP - K * y0];
    x.setTransform(...mul(view, mats[j].M));
    x.drawImage(im, 0, 0);
    x.restore();
  };
  const label = (t, px, py, align = 'center') => {
    if (!labels) return;
    x.fillStyle = '#eef1f3';
    x.font = '700 30px "Inter Tight",Inter,sans-serif';
    x.textBaseline = 'middle';
    x.textAlign = align;
    x.fillText(t, align == 'center' ? px + PW / 2 : align == 'left' ? px + 16 : px + PW - 16, py + TOP / 2);
  };
  const guides = (px, py, wd) => {
    if (!lines) return;
    x.strokeStyle = 'rgba(232,37,26,.85)';
    x.lineWidth = 2;
    const ys = [fr.sm[1], fr.hm[1]];
    if (isOn('nose')) ys.push(ref.pts.nose[1]);
    if (isOn('navel')) ys.push(ref.pts.navel[1]);
    for (const y of ys) {
      const yy = py + TOP + K * (y - y0);
      x.beginPath();
      x.moveTo(px, yy);
      x.lineTo(px + wd, yy);
      x.stroke();
    }
  };

  if (how == 'grid') {
    list.forEach((e, j) => {
      const px = (j % 3) * (PW + GAP), py = Math.floor(j / 3) * (PH + TOP + GAP);
      draw(j, px, py, 1);
      label(fmtDate(e.date), px, py);
      guides(px, py, PW);
    });
  } else if (how == 'single') {
    draw(0, 0, 0, 1);
    label(fmtDate(list[0].date), 0, 0);
    guides(0, 0, PW);
  } else if (how == 'blend') {
    draw(1, 0, 0, 1);
    draw(0, 0, 0, 1 - mix);
    label(fmtDate(list[0].date) + ' über ' + fmtDate(list[1].date), 0, 0);
    guides(0, 0, PW);
  } else if (how == 'wipe') {
    draw(1, 0, 0, 1);
    draw(0, 0, 0, 1, PW * mix);
    x.fillStyle = '#fff';
    x.fillRect(PW * mix - 1.5, TOP, 3, PH);
    label(fmtDate(list[0].date), 0, 0, 'left');
    label(fmtDate(list[1].date), 0, 0, 'right');
    guides(0, 0, PW);
  }
  return { mats, fr };
}
