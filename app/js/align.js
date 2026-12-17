// Ausrichtung zweier Bilder und Zeichnen des Vergleichsbildes.
//
// Jedes Bild wird mit einer Ähnlichkeitstransformation (Skalierung, Verschiebung, optional
// Drehung) auf das Referenzbild gelegt. Die Transformation wird nach kleinsten Quadraten über
// die gewählten Punkte bestimmt; dazu kommt die manuelle Feinkorrektur (adj). Der Körper selbst
// wird dabei nicht verzerrt.
//
// Anker sind die Schultern: Sie werden in fast jeder Pose zuverlässig erkannt. Standardmäßig
// kommt die Kniemitte dazu: Knie sind auch in Unterwäsche gut zu sehen und liegen weit von den
// Schultern weg, das macht die Größe genau. Alle Punkte außer den Schultern zählen nur, wenn sie
// zu den Schultern passen (siehe choosePoints). Von hinten oder wenn Arme und Hände davor sind,
// rät die Erkennung Hüfte und Bauchnabel oft falsch.
//
// Matrizen im Canvas-Format [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f

import { mid, fmtDate } from './util.js';
import { loadImage } from './store.js';

/**
 * Ausrichtungspunkte; `on` = wird für die Ausrichtung benutzt (im Vergleich umschaltbar).
 * nose ist der rote Punkt am Hals: von vorne die Halsgrube, von hinten der Nacken (der
 * Schlüssel heißt aus alten Zeiten noch nose). kn ist die Mitte zwischen den Knien.
 */
export const KEYS = [
  { k: 'nose', c: '#e8251a', on: false },
  { k: 'ls', c: '#1f7ae0', on: true },
  { k: 'rs', c: '#1f7ae0', on: true },
  { k: 'navel', c: '#f0a500', on: false },
  { k: 'lh', c: '#16a06a', on: false },
  { k: 'rh', c: '#16a06a', on: false },
  { k: 'kn', c: '#8a4dd6', on: true },
];
const isOn = (k) => KEYS.find((K) => K.k === k).on;

/** Gruppen, die gemeinsam benutzt oder weggelassen werden. */
const OPTIONAL_GROUPS = [['kn'], ['lh', 'rh'], ['nose'], ['navel']];

/**
 * Wie weit ein Punkt von der Stelle entfernt liegen darf, an der ihn die Schultern erwarten
 * lassen: 12 % seines Abstands zur Schultermitte, mindestens 0,18 Schulterbreiten. Weiter
 * entfernte Punkte (Knie) bekommen so mehr Spielraum als nahe (Hals, Hüfte). Nachgemessen an
 * echten Vergleichen: Hüfte auf den Fäusten 0,27, Hüfte von hinten 0,21, brauchbare Hüfte 0,12
 * Schulterbreiten. Selbst gesetzte Punkte bekommen doppelt so viel Spielraum.
 */
export const MAX_OFF_SHARE = 0.12;
export const MAX_OFF_MIN = 0.18;
/** Darunter gilt ein Punkt als verdeckt (Sichtbarkeit laut MediaPipe, 0–1). */
export const MIN_VISIBILITY = 0.5;

/** Rückenansicht? Gespeichert seit dieser Version, sonst aus Posenname oder Fingerabdruck. */
export function isBackView(e) {
  if (!e) return false;
  if (/r(ü|ue)cken|back/i.test(e.pose || '')) return true;
  if (e.view) return e.view === 'back';
  return Array.isArray(e.desc) && e.desc.at(-1) === 0; // letzter Wert: Gesicht sichtbar
}

/** Namen der Punktgruppen, je nach Ansicht. */
export const pointNames = (back) => ({
  ls: 'Schultern',
  kn: 'Kniemitte',
  lh: 'Hüfte',
  nose: back ? 'Nacken' : 'Halsgrube',
  navel: back ? 'unterer Rücken' : 'Bauchnabel',
});

/** Wohin die Punkte gehören, für den Editor. */
export const pointHelp = (back) => ({
  ls: 'Blau: Schultern, auf die knöcherne Schulterecke (nicht auf den Muskel)',
  kn: back ? 'Lila: Kniemitte, zwischen die Kniekehlen' : 'Lila: Kniemitte, zwischen die Kniescheiben',
  lh: 'Grün: Hüfte',
  nose: back ? 'Rot: Nacken, auf den vorstehenden Halswirbel' : 'Rot: Halsgrube, die Mulde oben am Brustbein',
  navel: back ? 'Gelb: unterer Rücken, zwischen die zwei Grübchen' : 'Gelb: Bauchnabel',
});
export const groupOf = (k) => (k === 'rs' ? 'ls' : k === 'rh' ? 'lh' : k);

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/**
 * Welche Punkte für die Ausrichtung von e auf ref zählen.
 * Ergebnis: {keys, dropped: [{k, why: 'verdeckt' | 'passt nicht', off}]}, k = Gruppe (ls, lh, nose, navel).
 */
export function choosePoints(e, ref, rotate) {
  // Gewählte Punkte, die in beiden Bildern vorhanden sind (alte Einträge haben noch keine Kniemitte)
  const on = KEYS.filter((K) => K.on && e.pts[K.k] && ref.pts[K.k]).map((K) => K.k);
  // Ohne Schultern als Anker: alle gewählten Punkte gleich behandeln (wie früher)
  if (!on.includes('ls')) return { keys: on.length >= 2 ? on : ['ls', 'rs', 'lh', 'rh'], dropped: [] };
  const keys = ['ls', 'rs'], dropped = [];
  if (e === ref) return { keys: on, dropped };
  const base = fit(e.pts, ref.pts, rotate, keys);
  const sm = mid(ref.pts.ls, ref.pts.rs), sw = dist(ref.pts.ls, ref.pts.rs) || 1;
  for (const g of OPTIONAL_GROUPS) {
    if (!on.includes(g[0])) continue;
    const moved = g.some((k) => e.moved?.[k] || ref.moved?.[k]);
    const hidden = !moved && g.some((k) => (e.pv?.[k] ?? 1) < MIN_VISIBILITY || (ref.pv?.[k] ?? 1) < MIN_VISIBILITY);
    const off = Math.max(...g.map((k) => dist(apply(base.m, e.pts[k]), ref.pts[k]))) / sw;
    const reach = Math.max(...g.map((k) => dist(ref.pts[k], sm))) / sw; // Abstand zur Schultermitte
    const limit = Math.max(MAX_OFF_MIN, MAX_OFF_SHARE * reach) * (moved ? 2 : 1);
    if (hidden) dropped.push({ k: g[0], why: 'verdeckt', off });
    else if (off > limit) dropped.push({ k: g[0], why: 'passt nicht', off });
    else keys.push(...g);
  }
  return { keys, dropped };
}

const IDENTITY = { m: [1, 0, 0, 1, 0, 0], s: 1, th: 0, tx: 0, ty: 0, rms: 0 };

/**
 * Ähnlichkeitstransformation, die die Punkte A möglichst genau auf B legt.
 * Ergebnis: Matrix m, Skalierung s, Drehung th (rad), Verschiebung tx/ty, Restfehler rms (px).
 */
export function fit(A, B, rotate, keys) {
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

/**
 * Rumpflänge (Schulter- bis Hüftmitte) für Ausschnitt und Feinkorrektur. Sobald du im Editor
 * Punkte verschiebst, merkt sich die App die Länge davor (frameT). Sonst würde der Ausschnitt
 * springen, etwa wenn die grünen Punkte als eigener Bezugspunkt auf der Brust landen.
 */
export function torsoLength(e) {
  if (e.frameT) return e.frameT;
  const P = e.pts, sm = mid(P.ls, P.rs), hm = mid(P.lh, P.rh);
  const t = dist(sm, hm);
  // Hüfte schon verschoben, aber ohne gemerkte Länge (Fassung davor): aus der Schulterbreite schätzen
  if (e.moved?.lh || e.moved?.rh) return Math.max(t, 1.6 * dist(P.ls, P.rs));
  return t;
}

/** Bezugsrahmen der Referenz: Schulter- und Hüftmitte, Rumpflänge T, Rumpfmitte C. */
export function frameOf(ref) {
  const B = ref.pts, sm = mid(B.ls, B.rs), hm = mid(B.lh, B.rh);
  return { sm, hm, T: Math.max(20, torsoLength(ref)), C: mid(sm, hm) };
}

/** Feinkorrektur als Matrix: um die Rumpfmitte skalieren/drehen, in Rumpflängen verschieben. */
function adjustMatrix(e, fr) {
  const a = e.adj || { s: 1, dx: 0, dy: 0, r: 0 };
  const r = (a.r * Math.PI) / 180, A = a.s * Math.cos(r), B = a.s * Math.sin(r), C = fr.C;
  return [A, B, -B, A, C[0] - (A * C[0] - B * C[1]) + a.dx * fr.T, C[1] - (B * C[0] + A * C[1]) + a.dy * fr.T];
}

/**
 * Gesamttransformation eines Eintrags auf die Referenz:
 * {M, F (automatischer Anteil), keys (benutzte Punkte), dropped (weggelassene Gruppen)}.
 */
export function matrixOf(e, ref, fr, rotate) {
  const { keys, dropped } = choosePoints(e, ref, rotate);
  const F = e === ref ? IDENTITY : fit(e.pts, ref.pts, rotate, keys);
  return { M: mul(adjustMatrix(e, fr), F.m), F, keys, dropped };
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
    // Linien auf Höhe der gewählten Punkte der Referenz
    const ys = [fr.sm[1]];
    if (isOn('lh')) ys.push(fr.hm[1]);
    for (const k of ['kn', 'nose', 'navel']) if (isOn(k) && ref.pts[k]) ys.push(ref.pts[k][1]);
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
