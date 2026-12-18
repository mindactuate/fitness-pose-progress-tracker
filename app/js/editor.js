// Ausrichtungs-Editor: Punkte im Bild verschieben (mit Lupe) und Feinkorrektur per Regler.

import { $, status, esc, fmtDate, fmtNum } from './util.js';
import { state, loadImage, putEntry, deleteEntry, reload, entriesOf, setPointChoice } from './store.js';
import { KEYS, render, matrixOf, frameOf, torsoLength, isBackView, pointHelp, groupOf, groupsFor, ordered, currentChoice } from './align.js';
import { snapToSpot } from './skin.js';
import { pointsOf } from './frames.js';
import { guessPoints } from './detect.js';
import { POINTS_VERSION } from './upgrade.js';
import { selectedEntries, renderOptions, droppedText } from './compare.js';
import { on, emit } from './events.js';

const NO_ADJ = { s: 1, dx: 0, dy: 0, r: 0 };
const ed = $('ed');
const ctx = ed.getContext('2d');
let entry = null; // bearbeiteter Eintrag
let image = null; // sein Bild
let view = null; // {sc: Anzeigemaßstab, dpr}
let drag = null; // {k: Punkt, ox, oy: Versatz zum Zeiger}
let used = null; // Punkte, die die Ausrichtung gerade benutzt (null = alle); die übrigen erscheinen blass

const save = () => putEntry(entry).catch(() => {});
const redrawCompare = () => emit('compare:redraw');

async function openEditor(id) {
  const L = selectedEntries();
  entry = state.entries.find((e) => e.id == id);
  if (!entry) return;
  entry.adj = entry.adj || { ...NO_ADJ };
  $('edSel').innerHTML = L.map(
    (e) => `<option value="${e.id}"${e.id === id ? ' selected' : ''}>${esc(fmtDate(e.date))}${e === L.at(-1) ? ' (Referenz)' : ''}</option>`,
  ).join('');
  image = await loadImage(entry);
  if (isBackView(L.at(-1) || entry) && !entry.pts.m1) await proposeMarks();
  $('edS').hidden = false;
  $('delAsk').hidden = true;
  setSliders();
  layout();
  drawPreview();
  $('edS').scrollIntoView({ block: 'start' });
}

// ---------- Merkpunkte (Rücken)

const invert = ([a, b, c, d, e, f]) => {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};
const shoulderWidth = (P) => Math.hypot(P.ls[0] - P.rs[0], P.ls[1] - P.rs[1]) || 100;

/**
 * Merkpunkte in diesem Bild vorschlagen: von einem Bild derselben Pose, in dem du sie schon
 * gesetzt hast, über die aktuelle Ausrichtung herüberrechnen und auf den nächsten dunklen
 * Fleck einrasten. Vorschläge zählen erst, wenn du sie antippst oder verschiebst.
 */
async function proposeMarks() {
  const ref = selectedEntries().at(-1);
  const set = (e) => e !== entry && e.pts.m1 && e.pts.m2 && e.moved?.m1 && e.moved?.m2;
  const src = ref && set(ref) ? ref : entriesOf(entry.pose).find(set);
  if (!src) return false;
  const { rotate } = renderOptions();
  const back = invert(matrixOf(entry, src, frameOf(src), rotate).M);
  const r = 0.05 * shoulderWidth(ordered(entry.pts));
  for (const k of ['m1', 'm2']) {
    const p = [back[0] * src.pts[k][0] + back[2] * src.pts[k][1] + back[4], back[1] * src.pts[k][0] + back[3] * src.pts[k][1] + back[5]];
    entry.pts[k] = (image && snapToSpot(image, p, r)) || p;
  }
  entry.pv = { ...entry.pv, m1: 0, m2: 0 };
  await save();
  redrawCompare();
  return true;
}

/** Erste Merkpunkte: grob in die Mitte des Rückens, oben und unten; du ziehst sie auf Leberflecke. */
async function placeMarks() {
  if (!(await proposeMarks())) {
    const P = ordered(entry.pts), sm = [(P.ls[0] + P.rs[0]) / 2, (P.ls[1] + P.rs[1]) / 2];
    const hm = P.lh && P.rh ? [(P.lh[0] + P.rh[0]) / 2, (P.lh[1] + P.rh[1]) / 2] : [sm[0], sm[1] + 1.5 * shoulderWidth(P)];
    const at = (f, dx) => [sm[0] + (hm[0] - sm[0]) * f + dx, sm[1] + (hm[1] - sm[1]) * f];
    const sw = shoulderWidth(P);
    entry.pts.m1 = at(0.25, -0.1 * sw);
    entry.pts.m2 = at(0.8, 0.15 * sw);
    entry.pv = { ...entry.pv, m1: 0, m2: 0 };
    await save();
  }
  for (const K of KEYS) if (groupOf(K.k) === 'm1') K.on = true;
  await setPointChoice(entry.pose, currentChoice());
  redrawCompare();
}

/**
 * Alle Punkte dieses Bildes neu erkennen, wie beim Speichern: Selbst gesetzte Punkte und
 * Merkpunkte fallen weg, der Bildausschnitt richtet sich wieder nach den erkannten Punkten.
 */
async function resetPoints() {
  if (!entry || !image) return;
  status('Erkenne die Punkte neu …');
  const found = await pointsOf(image);
  const W = entry.W || image.naturalWidth, H = entry.H || image.naturalHeight;
  const sx = W / image.naturalWidth, sy = H / image.naturalHeight;
  entry.pts = found ? Object.fromEntries(Object.entries(found.pts).map(([k, [x, y]]) => [k, [x * sx, y * sy]])) : guessPoints(W, H);
  entry.pv = found ? found.pv : {};
  if (found) entry.view = found.view;
  entry.ptsV = POINTS_VERSION;
  delete entry.moved;
  delete entry.frameT;
  await save();
  status(found ? 'Punkte zurückgesetzt.' : 'Punkte zurückgesetzt. Keine Person erkannt, bitte von Hand setzen.');
  drawPoints();
  redrawCompare();
}

// ---------- Feinkorrektur

function setSliders() {
  const a = entry.adj;
  $('aS').value = a.s * 100;
  $('aX').value = a.dx * 100;
  $('aY').value = a.dy * 100;
  $('aR').value = a.r;
  showAdjustment();
}

function showAdjustment() {
  const a = entry.adj;
  $('aSv').textContent = fmtNum(a.s * 100, 1) + ' %';
  $('aXv').textContent = fmtNum(a.dx * 100, 1) + ' %';
  $('aYv').textContent = fmtNum(a.dy * 100, 1) + ' %';
  $('aRv').textContent = fmtNum(a.r, 1) + '°';
}

/**
 * Welche Punkte die Ausrichtung für dieses Bild weglässt, und warum. Beim Referenzbild: was bei
 * irgendeinem der verglichenen Bilder wegfällt.
 */
function updateDropped() {
  const L = selectedEntries(), ref = L.at(-1);
  if (!entry || !ref) return;
  const { rotate } = renderOptions(), fr = frameOf(ref);
  const others = entry === ref ? L.filter((e) => e !== ref) : [entry];
  const list = new Map();
  used = others.length ? new Set() : null;
  let anchor = 'Haut';
  for (const e of others) {
    const r = matrixOf(e, ref, fr, rotate);
    if (r.anchor === 'Schultern') anchor = r.anchor;
    for (const d of r.dropped) list.set(d.k, d);
    for (const k of r.keys) used.add(k);
  }
  const help = pointHelp(isBackView(ref));
  const shown = [...new Set(visibleKeys().map(groupOf))].map((k) => help[k]);
  $('edMarks').hidden = !isBackView(ref) || !!entry.pts.m1;
  $('edHint').textContent =
    'Punkte ziehen, beim Ziehen zeigt eine Lupe die Stelle vergrößert. ' + shown.join('. ') + '. Welche Punkte zählen, wählst du oben bei „Ausrichten nach“.';
  const why = $('edWhy');
  why.hidden = !list.size;
  why.textContent = list.size
    ? droppedText([...list.values()], isBackView(ref), anchor) +
      '. Blasse Punkte zählen nicht. Tippst du sie an oder ziehst sie an die richtige Stelle, zählen sie, sofern sie dann passen.'
    : '';
}

/** Vorschau: dieses Bild halbtransparent über der Referenz. */
async function drawPreview() {
  const L = selectedEntries();
  if (!entry || !L.length || $('edS').hidden) return;
  updateDropped();
  drawPoints();
  const ref = L.at(-1);
  const opts = { ...renderOptions(), labels: false };
  if (entry === ref) await render($('prev'), [ref], ref, 'single', opts);
  else await render($('prev'), [entry, ref], ref, 'blend', { ...opts, mix: 0.5 });
}

// ---------- Punkte im Bild

/** Nur die Punkte zeigen, die zur Ansicht gehören, gerade gewählt sind und im Bild vorhanden. */
const visibleKeys = () => {
  const groups = groupsFor(isBackView(selectedEntries().at(-1) || entry));
  return KEYS.filter((K) => K.on && entry?.pts[K.k] && groups.includes(groupOf(K.k))).map((K) => K.k);
};

function layout() {
  if (!image || $('edS').hidden) return;
  const dpr = devicePixelRatio || 1;
  const maxW = ed.parentElement.clientWidth || 300, maxH = innerHeight * 0.6;
  const sc = Math.min(maxW / image.naturalWidth, maxH / image.naturalHeight);
  const w = Math.round(image.naturalWidth * sc), h = Math.round(image.naturalHeight * sc);
  ed.style.width = w + 'px';
  ed.style.height = h + 'px';
  ed.width = w * dpr;
  ed.height = h * dpr;
  view = { sc, dpr };
  drawPoints();
}

function drawPoints() {
  if (!image || !view) return;
  const { sc, dpr } = view, P = entry.pts;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.drawImage(image, 0, 0, image.naturalWidth * sc, image.naturalHeight * sc);
  const q = (k) => [P[k][0] * sc, P[k][1] * sc];
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  const keys = visibleKeys();
  for (const [a, b] of [['ls', 'rs'], ['lh', 'rh'], ['m1', 'm2']].filter(([a]) => keys.includes(a))) {
    ctx.beginPath();
    ctx.moveTo(...q(a));
    ctx.lineTo(...q(b));
    ctx.stroke();
  }
  for (const K of KEYS.filter((K) => keys.includes(K.k))) {
    const [x, y] = q(K.k);
    const off = used && !used.has(K.k);
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, 7);
    ctx.fillStyle = K.c;
    ctx.globalAlpha = off ? 0.4 : 1;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.setLineDash(off ? [4, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  if (drag) drawLoupe(q(drag.k), P[drag.k], sc);
}

/** Lupe in der Ecke gegenüber dem gezogenen Punkt, dreifach vergrößert. */
function drawLoupe([x], point, sc) {
  const R = 60, Z = 3;
  const cx = x < ed.clientWidth / 2 ? ed.clientWidth - R - 10 : R + 10, cy = R + 10;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 7);
  ctx.clip();
  const s = R / (Z * sc);
  ctx.drawImage(image, point[0] - s, point[1] - s, 2 * s, 2 * s, cx - R, cy - R, 2 * R, 2 * R);
  ctx.strokeStyle = '#e8251a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy);
  ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R);
  ctx.lineTo(cx, cy + R);
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 7);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

const pointerPos = (e) => {
  const r = ed.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};

function onPointerDown(e) {
  if (!entry || !view) return;
  const [x, y] = pointerPos(e), P = entry.pts;
  let best = null, bestDist = 34; // Fangradius in px
  for (const k of visibleKeys()) {
    const d = Math.hypot(P[k][0] * view.sc - x, P[k][1] * view.sc - y);
    if (d < bestDist) {
      bestDist = d;
      best = k;
    }
  }
  if (!best) return;
  e.preventDefault(); // keine Textauswahl beim Ziehen
  document.documentElement.classList.add('dragging');
  getSelection()?.removeAllRanges();
  drag = { k: best, ox: P[best][0] * view.sc - x, oy: P[best][1] * view.sc - y };
  if (entry.frameT == null) entry.frameT = torsoLength(entry); // Ausschnitt bleibt, wie er war
  entry.moved = { ...entry.moved, [best]: true }; // selbst gesetzt: zählt auch, wenn als verdeckt gemeldet
  ed.setPointerCapture(e.pointerId);
  drawPoints();
}

function onPointerMove(e) {
  if (!drag) return;
  const [x, y] = pointerPos(e);
  entry.pts[drag.k] = [
    Math.max(0, Math.min(image.naturalWidth, (x + drag.ox) / view.sc)),
    Math.max(0, Math.min(image.naturalHeight, (y + drag.oy) / view.sc)),
  ];
  drawPoints();
}

async function onPointerUp() {
  if (!drag) return;
  drag = null;
  document.documentElement.classList.remove('dragging');
  drawPoints();
  redrawCompare();
  await save();
}

// ---------- Ereignisse

export function initEditor() {
  $('edSel').addEventListener('change', (e) => openEditor(e.target.value));
  for (const id of ['aS', 'aX', 'aY', 'aR']) {
    $(id).addEventListener('input', () => {
      entry.adj = { s: $('aS').value / 100, dx: $('aX').value / 100, dy: $('aY').value / 100, r: +$('aR').value };
      showAdjustment();
      redrawCompare();
    });
    $(id).addEventListener('change', save);
  }
  $('aReset').addEventListener('click', async () => {
    entry.adj = { ...NO_ADJ };
    setSliders();
    redrawCompare();
    await save();
  });
  $('edDone').addEventListener('click', () => ($('edS').hidden = true));
  $('edMarks').addEventListener('click', placeMarks);
  $('edResetPts').addEventListener('click', resetPoints);
  $('edDel').addEventListener('click', () => ($('delAsk').hidden = false));
  $('delNo').addEventListener('click', () => ($('delAsk').hidden = true));
  $('delYes').addEventListener('click', async () => {
    await deleteEntry(entry.id);
    $('edS').hidden = true;
    status('Bild gelöscht.');
    await reload();
  });

  ed.addEventListener('pointerdown', onPointerDown);
  // iOS startet sonst bei längerem Halten eine Textauswahl in der Umgebung (Hinweistexte)
  ed.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  ed.addEventListener('pointermove', onPointerMove);
  ed.addEventListener('pointerup', onPointerUp);
  ed.addEventListener('pointercancel', onPointerUp);
  new ResizeObserver(layout).observe(ed.parentElement);

  on('editor:open', ({ id }) => openEditor(id));
  // Bild woanders gelöscht (z. B. unter „Posen & Daten“ → Termine): Editor schließen
  on('data-changed', () => {
    if (entry && !state.entries.some((e) => e.id === entry.id)) $('edS').hidden = true;
  });
  on('compare:drawn', drawPreview);
}
