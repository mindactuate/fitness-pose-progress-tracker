// Punkte auf der Haut finden: Brustwarzen und Bauchnabel (von vorne), dunkle Flecken
// (Leberflecke, für die Merkpunkte am Rücken).
//
// Brustwarzen und Bauchnabel liegen fest auf dem Rumpf und verschieben sich mit Training kaum.
// An echten Progress-Bildern waren sie als Bezug etwa viermal genauer als die Schultern, die
// MediaPipe nur schätzt (Mittel 1,8 % statt 8 % der Schulterbreite, siehe README).
//
// Verfahren: Ausschnitt des Rumpfs so verkleinern, dass die Schultern WORK px breit sind, in
// Lab umrechnen und Flecken mit einer Differenz zweier Weichzeichnungen (DoG) suchen:
// Brustwarzen rötlich und dunkler als die Haut, Bauchnabel dunkel. Gesucht wird nur dort, wo die
// Schultern sie erwarten lassen; das Ergebnis muss zusammenpassen (Abstand, Höhe).

import { makeCanvas, mid } from './util.js';

const WORK = 200; // Schulterbreite im Arbeitsbild (px)
const canvas = makeCanvas(1, 1);
const ctx = canvas.getContext('2d', { willReadFrequently: true });

/**
 * Mindestkontrast der Flecken (DoG-Wert, Lab-Einheiten). Gemessen: Brustwarzen in drei
 * Frontbildern 13,4–14,8, bestes Fehlsignal in Rückenbildern 10,4; Bauchnabel 17–22.
 */
export const MIN_NIPPLE = 12;
export const MIN_NAVEL = 8;

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i / 255));
const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** Ausschnitt [x0, y0, w, h] (Bildpixel) im Maßstab k als Lab-Kanäle L und a. */
function labOf(src, x0, y0, w, h, k) {
  const W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k));
  canvas.width = W;
  canvas.height = H;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(src, x0, y0, w, h, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H), A = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = LIN[d[4 * i]], g = LIN[d[4 * i + 1]], b = LIN[d[4 * i + 2]];
    const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505;
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const fy = fLab(Y);
    L[i] = 116 * fy - 16;
    A[i] = 500 * (fLab(X) - fy);
  }
  return { L, A, W, H };
}

/** Gaußscher Weichzeichner, getrennt in x und y. */
function blur(src, W, H, sigma) {
  const r = Math.max(1, Math.ceil(3 * sigma)), k = new Float32Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * src[y * W + Math.min(W - 1, Math.max(0, x + i))];
      tmp[y * W + x] = v;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x];
      out[y * W + x] = v;
    }
  return out;
}

/** Differenz zweier Weichzeichnungen: hoch, wo ein Fleck der Größe ~s1 heller ist als seine Umgebung. */
function dog(f, W, H, s1, s2) {
  const a = blur(f, W, H, s1), b = blur(f, W, H, s2);
  for (let i = 0; i < a.length; i++) a[i] -= b[i];
  return a;
}

/** Höchster Wert im Rechteck (Arbeitspixel): {x, y, v}. */
function peak(D, W, H, xa, xb, ya, yb) {
  let best = { x: 0, y: 0, v: -Infinity };
  const x0 = Math.max(0, Math.round(Math.min(xa, xb))), x1 = Math.min(W - 1, Math.round(Math.max(xa, xb)));
  const y0 = Math.max(0, Math.round(ya)), y1 = Math.min(H - 1, Math.round(yb));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) if (D[y * W + x] > best.v) best = { x, y, v: D[y * W + x] };
  return best;
}

/**
 * Brustwarzen und Bauchnabel in einer Frontansicht. pts braucht Schultern (ls, rs).
 * Ergebnis: {pts: {nl, nr, navel}, pv: {nl, nr, navel}} in Bildpixeln; pv ist 1, wenn der
 * Punkt sicher gefunden wurde, sonst 0 (dann zählt er erst, wenn du ihn im Editor setzt).
 * nl ist die Brustwarze links im Bild.
 */
export function findChestPoints(src, pts) {
  const { ls, rs } = pts;
  const sw = Math.hypot(ls[0] - rs[0], ls[1] - rs[1]);
  if (!(sw > 20)) return null;
  const c = mid(ls, rs), k = WORK / sw;
  const x0 = c[0] - 0.65 * sw, y0 = c[1] - 0.05 * sw, w = 1.3 * sw, h = 1.85 * sw;
  const { L, A, W, H } = labOf(src, x0, y0, w, h, k);
  const toImg = (p) => [x0 + p.x / k, y0 + p.y / k];
  const cx = (c[0] - x0) * k, cy = (c[1] - y0) * k; // Schultermitte im Arbeitsbild

  // Brustwarzen: rötlich und dunkler als die Haut, Warzenhof etwa 0,08 Schulterbreiten
  const f = new Float32Array(L.length);
  for (let i = 0; i < f.length; i++) f[i] = A[i] - 0.89 * L[i];
  const s = 0.028 * WORK, D = dog(f, W, H, s, 3 * s);
  const ya = cy + 0.12 * WORK, yb = cy + 0.6 * WORK;
  const left = peak(D, W, H, cx - 0.5 * WORK, cx - 0.1 * WORK, ya, yb);
  const right = peak(D, W, H, cx + 0.1 * WORK, cx + 0.5 * WORK, ya, yb);
  const d = Math.hypot(right.x - left.x, right.y - left.y);
  const nipplesOk =
    left.v >= MIN_NIPPLE && right.v >= MIN_NIPPLE && d > 0.45 * WORK && d < 0.9 * WORK && Math.abs(right.y - left.y) < 0.25 * d;

  // Bauchnabel: dunkler Fleck auf der Mittellinie, etwa 0,9–1,6 Brustwarzenabstände tiefer
  const m = nipplesOk ? { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 } : { x: cx, y: cy + 0.3 * WORK };
  const dd = nipplesOk ? d : 0.66 * WORK;
  const neg = new Float32Array(L.length);
  for (let i = 0; i < neg.length; i++) neg[i] = -L[i];
  const s2 = 0.02 * dd, N = dog(neg, W, H, s2, 4 * s2);
  const nav = peak(N, W, H, m.x - 0.25 * dd, m.x + 0.25 * dd, m.y + 0.9 * dd, m.y + 1.6 * dd);
  const navelOk = nav.v >= MIN_NAVEL && nav.y < H - 2;

  return {
    pts: { nl: toImg(left), nr: toImg(right), navel: toImg(nav) },
    pv: { nl: nipplesOk ? 1 : 0, nr: nipplesOk ? 1 : 0, navel: navelOk ? 1 : 0 },
    score: { nipples: Math.min(left.v, right.v), navel: nav.v }, // zum Kalibrieren
  };
}

/**
 * Dunkelsten kleinen Fleck (Leberfleck) im Umkreis von r Bildpixeln um p, oder null.
 * Für die Merkpunkte am Rücken: Ein Vorschlag rastet auf den Fleck ein, der dort sitzt.
 */
export function snapToSpot(src, p, r) {
  const k = Math.min(1, 60 / r); // Suchfeld etwa 120 px
  const x0 = p[0] - 2 * r, y0 = p[1] - 2 * r;
  const { L, W, H } = labOf(src, x0, y0, 4 * r, 4 * r, k);
  const neg = new Float32Array(L.length);
  for (let i = 0; i < neg.length; i++) neg[i] = -L[i];
  const s = Math.max(0.8, 1.8 * k), D = dog(neg, W, H, s, 4 * s);
  const c = 2 * r * k, best = peak(D, W, H, c - r * k, c + r * k, c - r * k, c + r * k);
  return best.v >= 3 ? [x0 + best.x / k, y0 + best.y / k] : null;
}
