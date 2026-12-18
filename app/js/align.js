// Ausrichtung zweier Bilder und Zeichnen des Vergleichsbildes.
//
// Jedes Bild wird mit einer Ähnlichkeitstransformation (Skalierung, Verschiebung, optional
// Drehung) auf das Referenzbild gelegt. Die Transformation wird nach kleinsten Quadraten über
// die gewählten Punkte bestimmt; dazu kommt die manuelle Feinkorrektur (adj). Der Körper selbst
// wird dabei nicht verzerrt.
//
// Anker sind Punkte auf der Haut, die sich mit Training kaum verschieben: von vorne Brustwarzen
// und Bauchnabel (automatisch erkannt, siehe skin.js), von hinten zwei Merkpunkte, die du auf
// zwei Leberflecke setzt. An echten Progress-Bildern waren beide deutlich genauer als die
// Schultern, die MediaPipe nur schätzt. Fehlen sie, springen die Schultern ein. Alle anderen
// Punkte zählen nur, wenn sie zu den Ankern passen (siehe choosePoints).
//
// Matrizen im Canvas-Format [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f

import { mid, fmtDate } from './util.js';
import { loadImage } from './store.js';

/**
 * Ausrichtungspunkte; `on` = darf für die Ausrichtung benutzt werden (im Vergleich umschaltbar).
 * nl/nr: Brustwarzen (nl links im Bild), m1/m2: Merkpunkte am Rücken (oben/unten, von dir auf
 * Leberflecke gesetzt). nose ist der rote Punkt am Hals: von vorne die Halsgrube, von hinten
 * der Nacken (der Schlüssel heißt aus alten Zeiten noch nose).
 */
export const KEYS = [
  { k: 'nl', c: '#ff4f9a', on: true },
  { k: 'nr', c: '#ff4f9a', on: true },
  { k: 'navel', c: '#f0a500', on: true },
  { k: 'm1', c: '#00b8d4', on: true },
  { k: 'm2', c: '#00b8d4', on: true },
  { k: 'ls', c: '#1f7ae0', on: true },
  { k: 'rs', c: '#1f7ae0', on: true },
  { k: 'lh', c: '#16a06a', on: false },
  { k: 'rh', c: '#16a06a', on: false },
  { k: 'nose', c: '#e8251a', on: false },
];
const isOn = (k) => !!KEYS.find((K) => K.k === k)?.on;
const DEFAULT_ON = Object.fromEntries(KEYS.map((K) => [K.k, K.on]));

/**
 * Auswahl „Ausrichten nach“ als {Gruppe: an/aus}, z. B. {nl: true, lh: false}. Sie gilt je Pose
 * und wird gespeichert (store.pointChoiceOf); fehlende Gruppen bekommen den Standard.
 */
export function setChoice(choice = {}) {
  for (const K of KEYS) K.on = choice[groupOf(K.k)] ?? DEFAULT_ON[K.k];
}
export const currentChoice = () => Object.fromEntries(KEYS.filter((K) => groupOf(K.k) === K.k).map((K) => [K.k, K.on]));

/** Punktgruppen je Ansicht, in der Reihenfolge für Auswahl und Editor. */
export const groupsFor = (back) => (back ? ['m1', 'ls', 'lh', 'nose'] : ['nl', 'navel', 'ls', 'lh', 'nose']);
/** Anker je Ansicht: Haben beide Bilder sie, richtet die App nur nach ihnen aus. */
const ANCHORS = { front: [['nl', 'nr'], ['navel']], back: [['m1', 'm2']] };
/** Paare, deren Seiten die Erkennung vertauschen kann. */
const PAIRS = [['ls', 'rs'], ['lh', 'rh'], ['nl', 'nr']];
const membersOf = (g) => (g === 'ls' ? ['ls', 'rs'] : g === 'lh' ? ['lh', 'rh'] : g === 'nl' ? ['nl', 'nr'] : g === 'm1' ? ['m1', 'm2'] : [g]);

/**
 * Wie weit ein Punkt von der Stelle entfernt liegen darf, an der ihn die Anker erwarten lassen:
 * 12 % seines Abstands zur Mitte der Anker, mindestens 0,18 Schulterbreiten. Nachgemessen an
 * echten Vergleichen: Hüfte auf den Fäusten 0,27, Hüfte von hinten 0,21, brauchbare Hüfte 0,12
 * Schulterbreiten. Selbst gesetzte Punkte bekommen doppelt so viel Spielraum.
 */
export const MAX_OFF_SHARE = 0.12;
export const MAX_OFF_MIN = 0.18;
/** Darunter gilt ein Punkt als verdeckt bzw. nicht gefunden (0–1). */
export const MIN_VISIBILITY = 0.5;

/** Rückenansicht? Gespeichert seit dieser Version, sonst aus Posenname oder Fingerabdruck. */
export function isBackView(e) {
  if (!e) return false;
  if (/r(ü|ue)cken|back|hinten/i.test(e.pose || '')) return true;
  if (e.view) return e.view === 'back';
  return Array.isArray(e.desc) && e.desc.at(-1) === 0; // letzter Wert: Gesicht sichtbar
}

/** Namen der Punktgruppen, je nach Ansicht. */
export const pointNames = (back) => ({
  nl: 'Brustwarzen',
  navel: 'Bauchnabel',
  m1: 'Merkpunkte',
  ls: 'Schultern',
  lh: 'Hüfte',
  nose: back ? 'Nacken' : 'Halsgrube',
});

/** Wohin die Punkte gehören, für den Editor. */
export const pointHelp = (back) => ({
  nl: 'Rosa: Brustwarzen, jeweils in die Mitte',
  navel: 'Gelb: Bauchnabel',
  m1: 'Türkis: Merkpunkte, auf zwei markante, einzeln stehende Leberflecke, einen oben und einen unten am Rücken, in jedem Bild dieselben',
  ls: 'Blau: Schultern, nur Ersatz, wenn die anderen Punkte fehlen; auf die knöcherne Schulterecke (nicht auf den Muskel)',
  lh: 'Grün: Hüfte',
  nose: back ? 'Rot: Nacken, auf den vorstehenden Halswirbel' : 'Rot: Halsgrube, die Mulde oben am Brustbein',
});
export const groupOf = (k) => ({ rs: 'ls', rh: 'lh', nr: 'nl', m2: 'm1' })[k] || k;

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/**
 * Punkte mit einheitlicher Seitenzuordnung: In jedem Paar steht der Punkt weiter links im Bild
 * zuerst. Die Erkennung vertauscht von hinten manchmal links und rechts; ohne diese Ordnung
 * käme dann ein gespiegeltes oder auf dem Kopf stehendes Bild heraus.
 */
export function ordered(P) {
  const Q = { ...P };
  for (const [a, b] of PAIRS) if (Q[a] && Q[b] && Q[a][0] > Q[b][0]) [Q[a], Q[b]] = [Q[b], Q[a]];
  return Q;
}

/**
 * Sind die Schulterpunkte vermutlich falsch erkannt? Die Punkte sind Gelenke, nicht die
 * Körperbreite: Die Hüftgelenke sitzen im Becken und liegen bei jeder Figur deutlich enger
 * beieinander als die Schultergelenke. In echten Bildern (vorne und hinten) lagen die
 * Schulterpunkte 1,7- bis 2,3-mal so weit auseinander wie die Hüftpunkte; im einzigen falsch
 * erkannten Bild (beide Schultern auf der Wirbelsäule) nur 0,24-mal. Die Grenze 0,6 lässt nach
 * beiden Seiten viel Luft.
 */
export const SHOULDER_HIP_MIN = 0.6;
export function shouldersImplausible(P) {
  if (!P.ls || !P.rs || !P.lh || !P.rh) return false;
  return dist(P.ls, P.rs) < SHOULDER_HIP_MIN * dist(P.lh, P.rh);
}

/** Punkt sichtbar bzw. gefunden: selbst gesetzt oder laut Erkennung sicher genug. */
const seen = (e, k) => !!e.moved?.[k] || (e.pv?.[k] ?? 1) >= MIN_VISIBILITY;

/**
 * Welche Punkte für die Ausrichtung von e auf ref zählen.
 * Ergebnis: {keys, anchor: 'Haut' | 'Schultern', dropped: [{k, why, off}]}; k = Gruppe,
 * why = 'verdeckt' | 'passt nicht' | 'unplausibel'.
 */
export function choosePoints(e, ref, rotate) {
  const A = ordered(e.pts), B = ordered(ref.pts), back = isBackView(ref);
  const has = (k) => isOn(k) && A[k] && B[k];
  const groups = groupsFor(back).filter((g) => membersOf(g).every(has));
  if (e === ref) return { keys: groups.flatMap(membersOf), anchor: 'Haut', dropped: [] };
  const dropped = [];
  const usable = (g) => membersOf(g).every((k) => seen(e, k) && seen(ref, k));

  // Anker: Haut, sonst Schultern
  let anchors = ANCHORS[back ? 'back' : 'front'].map((g) => g[0]).filter((g) => groups.includes(g) && usable(g));
  let anchor = 'Haut';
  if (anchors.flatMap(membersOf).length < 2) {
    anchor = 'Schultern';
    anchors = groups.includes('ls') ? ['ls'] : [];
    if (!anchors.length) return { keys: ['ls', 'rs', 'lh', 'rh'].filter((k) => A[k] && B[k]), anchor, dropped };
    if (shouldersImplausible(A) || shouldersImplausible(B)) dropped.push({ k: 'ls', why: 'unplausibel', off: 0 });
  }
  const keys = anchors.flatMap(membersOf);
  const base = fit(A, B, rotate, keys);
  const center = keys.reduce((s, k) => [s[0] + B[k][0] / keys.length, s[1] + B[k][1] / keys.length], [0, 0]);
  const unit = Math.max(B.ls && B.rs ? dist(B.ls, B.rs) : 0, ...keys.map((k) => dist(B[k], center)), 1);

  for (const g of groups) {
    if (anchors.includes(g) || (anchor === 'Haut' && g === 'ls')) continue; // Schultern nur als Rückfall
    const ks = membersOf(g);
    const moved = ks.some((k) => e.moved?.[k] || ref.moved?.[k]);
    const off = Math.max(...ks.map((k) => dist(apply(base.m, A[k]), B[k]))) / unit;
    const reach = Math.max(...ks.map((k) => dist(B[k], center))) / unit;
    const limit = Math.max(MAX_OFF_MIN, MAX_OFF_SHARE * reach) * (moved ? 2 : 1);
    if (!usable(g)) dropped.push({ k: g, why: 'verdeckt', off });
    else if (off > limit) dropped.push({ k: g, why: 'passt nicht', off });
    else keys.push(...ks);
  }
  return { keys, anchor, dropped };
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
 * {M, F (automatischer Anteil), keys (benutzte Punkte), anchor, dropped (weggelassene Gruppen)}.
 */
export function matrixOf(e, ref, fr, rotate) {
  const { keys, anchor, dropped } = choosePoints(e, ref, rotate);
  const F = e === ref ? IDENTITY : fit(ordered(e.pts), ordered(ref.pts), rotate, keys);
  return { M: mul(adjustMatrix(e, fr), F.m), F, keys, anchor, dropped };
}

export const hasAdjustment = (e) => !!e.adj && (e.adj.s != 1 || e.adj.dx || e.adj.dy || e.adj.r);

// ---------- Zeichnen

/** Größe eines Bildfeldes im Vergleichsbild (Pixel), Abstand, Höhe der Beschriftung */
const PW = 600, PH = 900, GAP = 12, TOP = 64;
export const PANEL = { PW, PH, GAP, TOP };

/**
 * Zeichnet das Vergleichsbild.
 *   how: 'grid' (nebeneinander, max. 3 je Zeile) · 'single' · 'blend' (list[0] über list[1])
 *        · 'wipe' (links list[0], rechts list[1])
 *   opts: {zoom (Ausschnitt in % der Rumpflänge), lines, rotate, mix (0–1), labels,
 *          mag (Vergrößerung, 1 = ganzer Ausschnitt), center ([x, y] in Bildpunkten der Referenz),
 *          maxCols (Bilder je Zeile bei 'grid', Standard 3)}
 * Ergebnis: {mats, fr, guideGroups, view: {x0, y0, K, cols, center}}; mit view lassen sich Punkte
 * im Vergleichsbild in Bildpunkte der Referenz umrechnen (für den Zoom).
 */
export async function render(cv, list, ref, how, opts) {
  const { zoom = 270, lines = true, rotate = false, mix = 0.5, labels = true, mag = 1, center = null, maxCols = 3 } = opts;
  const ims = await Promise.all(list.map(loadImage));
  const fr = frameOf(ref);
  const h0 = (fr.T * zoom) / 100;
  const c = center || [(fr.sm[0] + fr.hm[0]) / 2, fr.sm[1] - 0.36 * h0 + h0 / 2];
  const h = h0 / Math.max(1, mag), w = (h * PW) / PH;
  const x0 = c[0] - w / 2, y0 = c[1] - h / 2, K = PH / h;
  const n = list.length;
  const cols = how == 'grid' ? Math.min(n, maxCols) : 1, rows = how == 'grid' ? Math.ceil(n / cols) : 1;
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
  // Hilfslinien nur auf Höhe der Punkte, nach denen gerade ausgerichtet wird
  const aligned = mats.filter((m, j) => list[j] !== ref);
  const guideGroups = [...new Set((aligned.length ? aligned : mats).flatMap((m) => m.keys).map(groupOf))];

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
    const P = ref.pts, ys = [];
    for (const g of guideGroups) {
      if (g === 'ls') ys.push(fr.sm[1]);
      else if (g === 'lh') ys.push(fr.hm[1]);
      else if (g === 'nl') ys.push((P.nl[1] + P.nr[1]) / 2);
      else if (g === 'm1') ys.push(P.m1[1], P.m2[1]);
      else if (P[g]) ys.push(P[g][1]);
    }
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
      const px = (j % cols) * (PW + GAP), py = Math.floor(j / cols) * (PH + TOP + GAP);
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
  return { mats, fr, guideGroups, view: { x0, y0, K, cols, center: c } };
}
