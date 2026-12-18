// Ansicht „Vergleichen“: Termine einer Pose auswählen und ausgerichtet anzeigen
// (nebeneinander, Wischen, Überblenden, Verlauf), Hinweise zur Ausrichtung, PNG sichern.

import { $, status, esc, fmtDate, fmtSeconds, fmtNum, shareOrDownload } from './util.js';
import { state, entriesOf, thumbUrl, pointChoiceOf, setPointChoice } from './store.js';
import { KEYS, render, matrixOf, hasAdjustment, isBackView, pointNames, groupOf, groupsFor, setChoice, currentChoice } from './align.js';
import { on, emit } from './events.js';
import { whenShown, isShown } from './views.js';
import { attachZoom } from './zoom.js';

let lastView = null; // Bezugsrahmen des zuletzt gezeichneten Vergleichsbildes (für den Zoom)
let zoom = null;
// Vollbild: eigene Canvas und eigener Zoom; hochkant wird der Inhalt um 90° gedreht
const fs = { open: false, rot: false, view: null, zoom: null };

const cmp = {
  pose: null,
  /** side | wipe | blend | time */
  mode: 'side',
  /** Pose → Set der ausgewählten Eintrags-IDs */
  selection: new Map(),
  playTimer: null,
};

/** Ausgewählte Einträge der aktuellen Pose, nach Datum. Der letzte ist die Referenz. */
export function selectedEntries() {
  const sel = cmp.selection.get(cmp.pose);
  return entriesOf(cmp.pose).filter((e) => sel?.has(e.id));
}

/** Einstellungen für align.render aus den Bedienelementen. */
export const renderOptions = () => ({
  zoom: +$('zoom').value,
  lines: $('lines').checked,
  rotate: $('rot').checked,
  mix: $('mix').value / 100,
});

function renderCompare() {
  const counts = Object.fromEntries(state.poses.map((p) => [p, entriesOf(p).length]));
  if (!cmp.pose || !counts[cmp.pose]) cmp.pose = state.poses.find((p) => counts[p]) || state.poses[0];
  $('poseTabs').innerHTML = state.poses
    .map((p) => `<button data-p="${esc(p)}" class="${p === cmp.pose ? 'on' : ''}" ${counts[p] ? '' : 'disabled'}>${esc(p)} (${counts[p]})</button>`)
    .join('');

  const list = entriesOf(cmp.pose);
  $('cmpEmpty').hidden = !!list.length;
  $('cmpBody').hidden = !list.length;
  if (!list.length) {
    $('edS').hidden = true;
    return;
  }
  // Auswahl bereinigen; ohne Auswahl ältesten und neuesten Termin vergleichen
  let sel = cmp.selection.get(cmp.pose);
  if (sel) for (const id of [...sel]) if (!list.some((e) => e.id === id)) sel.delete(id);
  if (!sel?.size) {
    sel = new Set([list[0].id, list.at(-1).id]);
    cmp.selection.set(cmp.pose, sel);
  }
  $('strip').innerHTML = list
    .map(
      (e) =>
        `<button class="tile${sel.has(e.id) ? ' sel' : ''}" data-id="${e.id}" aria-pressed="${sel.has(e.id)}">` +
        `<img src="${thumbUrl(e)}" alt="" loading="lazy" decoding="async">` +
        `<span>${esc(fmtDate(e.date))}${e.t != null ? '<br>' + fmtSeconds(e.t) : ''}</span></button>`,
    )
    .join('');
  const n = selectedEntries().length;
  $('tIdx').max = Math.max(0, n - 1);
  if (+$('tIdx').value > n - 1) $('tIdx').value = n - 1;
  scheduleDraw();
}

// ---------- Zeichnen (höchstens einmal pro Bildschirmbild, nur wenn sichtbar)

let drawPending = false;
let drawSeq = 0;

export function scheduleDraw() {
  if (drawPending || !isShown('cmp')) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    drawNow();
  });
}

async function drawNow() {
  const L = selectedEntries();
  if (!L.length) return;
  const seq = ++drawSeq;
  const ref = L.at(-1);
  let list, how;
  if (cmp.mode == 'time') {
    const i = Math.min(+$('tIdx').value, L.length - 1);
    list = [L[i]];
    how = 'single';
    $('timeT').textContent = `${fmtDate(L[i].date)} · ${i + 1} von ${L.length} (ausgerichtet auf ${fmtDate(ref.date)})`;
  } else if (cmp.mode == 'side') {
    list = L;
    how = 'grid';
  } else {
    list = L.length > 1 ? [L[0], ref] : [ref, ref];
    how = cmp.mode;
  }
  usePoseChoice(cmp.pose);
  const opts = renderOptions();
  renderPointChoice(isBackView(ref));
  if (fs.open) {
    // Vollbild: alle Termine in einer Zeile
    const r = await render($('fsOut'), list, ref, how, { ...opts, mag: fs.zoom.state.mag, center: fs.zoom.state.center, maxCols: list.length });
    if (seq !== drawSeq) return;
    fs.view = r.view;
    $('fsOut').dataset.zoom = fs.zoom.state.mag.toFixed(2);
    $('fsOut').dataset.cols = String(r.view.cols);
    $('fsOut').dataset.center = r.view.center.map((v) => Math.round(v)).join(',');
    fitFullscreen();
    emit('compare:drawn');
    return;
  }
  const r = await render($('out'), list, ref, how, { ...opts, mag: zoom?.state.mag, center: zoom?.state.center });
  if (seq !== drawSeq) return; // inzwischen neuer Auftrag
  lastView = r.view;
  $('out').dataset.zoom = (zoom?.state.mag || 1).toFixed(2);
  $('out').dataset.center = r.view.center.map((v) => Math.round(v)).join(',');
  $('zoomReset').hidden = !(zoom?.state.mag > 1);
  $('out').dataset.lines = opts.lines ? r.guideGroups.join(' ') : '';
  showWarnings(L, ref, r.fr, opts.rotate);
  showTransformText(list[0], ref, r.fr, opts.rotate);
  $('shot').hidden = true;
  emit('compare:drawn');
}

const shoulderWidth = (e) => Math.hypot(e.pts.ls[0] - e.pts.rs[0], e.pts.ls[1] - e.pts.rs[1]) || 1;

/** Wie groß die Person im Bild ist: Schulterbreite relativ zur langen Bildseite. */
const sizeInFrame = (e) => (e.W && e.H ? shoulderWidth(e) / Math.max(e.W, e.H) : null);

/** Welche Punkte weggelassen wurden, in Worten. */
export function droppedText(dropped, back, anchor = 'Schultern') {
  const names = pointNames(back);
  const to = anchor === 'Haut' ? (back ? 'zu den Merkpunkten' : 'zu Brustwarzen und Bauchnabel') : 'zu den Schultern';
  return dropped
    .map((d) =>
      d.why === 'unplausibel'
        ? 'Schulterpunkte vermutlich falsch erkannt (sie liegen enger beieinander als die Hüftgelenke), bitte im Editor setzen'
        : d.k === 'm1' && d.why === 'verdeckt'
          ? 'Merkpunkte noch nicht bestätigt (im Editor antippen oder verschieben)'
          : `${names[d.k]} ${d.why === 'verdeckt' ? (d.k === 'nl' || d.k === 'navel' ? 'nicht gefunden' : 'verdeckt') : 'passt nicht ' + to}, nicht benutzt`,
    )
    .join(' · ');
}

/** Hinweise, wenn ein Termin vermutlich anders aufgenommen wurde. */
function showWarnings(L, ref, fr, rotate) {
  const back = isBackView(ref);
  const warnings = [];
  for (const e of L) {
    if (e === ref) continue;
    const { F, keys, anchor, dropped } = matrixOf(e, ref, fr, rotate);
    const why = [];
    if (e.lens && ref.lens && e.lens !== ref.lens) why.push('andere Kamera oder anderes Objektiv');
    const size = sizeInFrame(e) / sizeInFrame(ref);
    if (size > 1.12) why.push(`du bist ${Math.round((size - 1) * 100)} % größer im Bild, die Kamera stand näher`);
    else if (size && size < 1 / 1.12) why.push(`du bist ${Math.round((1 - size) * 100)} % kleiner im Bild, die Kamera stand weiter weg`);
    if (dropped.length) why.push(droppedText(dropped, back, anchor));
    if (back && anchor === 'Schultern')
      why.push(ref.pts.m1 ? 'Merkpunkte fehlen in diesem Bild, setze sie unter „Ausrichten“' : 'genauer wird es mit zwei Merkpunkten auf Leberflecken (unter „Ausrichten“)');
    if (keys.length > 2 && F.rms > 0.08 * shoulderWidth(ref))
      why.push(`Punkte passen nach der Ausrichtung schlecht (Ø ${fmtNum((F.rms / shoulderWidth(ref)) * 100, 0)} % der Schulterbreite)`);
    if (why.length) {
      warnings.push(`<div class="w"><span><b>${esc(fmtDate(e.date))}:</b> ${why.join(' · ')}</span><button data-ed="${e.id}">Ausrichten</button></div>`);
    }
  }
  $('warn').innerHTML = warnings.join('') || (L.length > 1 ? '<div class="w">Keine Auffälligkeiten bei der Ausrichtung.</div>' : '');
}

function showTransformText(o, ref, fr, rotate) {
  if (o === ref) {
    $('tx').textContent = `Referenzbild (${fmtDate(ref.date)}), automatisch unverändert.`;
    return;
  }
  const { F, keys } = matrixOf(o, ref, fr, rotate);
  const names = pointNames(isBackView(ref));
  const used = [...new Set(keys.map(groupOf))].map((k) => names[k]);
  $('tx').textContent =
    `${fmtDate(o.date)} → ${fmtDate(ref.date)}: Skalierung ×${fmtNum(F.s, 3)} · Drehung ${fmtNum((F.th * 180) / Math.PI, 1)}° · ` +
    `Verschiebung ${fmtNum(F.tx, 0)} / ${fmtNum(F.ty, 0)} px · Restabweichung ${fmtNum(F.rms, 0)} px bei Rumpflänge ${fmtNum(fr.T, 0)} px` +
    (hasAdjustment(o) ? ' · mit Feinkorrektur' : '') +
    ` · ausgerichtet über ${used.join(', ')}.`;
}

// ---------- Abspielen (Verlauf)

function stopPlay() {
  if (!cmp.playTimer) return;
  clearInterval(cmp.playTimer);
  cmp.playTimer = null;
  $('play').textContent = 'Abspielen';
}

function togglePlay() {
  if (cmp.playTimer) return stopPlay();
  $('play').textContent = 'Anhalten';
  cmp.playTimer = setInterval(() => {
    const max = +$('tIdx').max;
    $('tIdx').value = (+$('tIdx').value + 1) % (max + 1);
    scheduleDraw();
  }, 900);
}

// ---------- PNG

function savePng() {
  $('out').toBlob(async (blob) => {
    const ok = blob && (await shareOrDownload('Pose-Progress.png', blob));
    if (!ok) {
      // Notlösung: Bild anzeigen, zum Gedrückthalten und Sichern
      const im = $('shot');
      im.src = $('out').toDataURL('image/png');
      im.hidden = false;
      status('Halte das Bild gedrückt, um es zu sichern.');
      im.scrollIntoView({ block: 'nearest' });
    }
  }, 'image/png');
}

// ---------- Ereignisse

/** Gespeicherte Auswahl „Ausrichten nach“ der Pose übernehmen (nur beim Wechsel der Pose). */
let choiceFor;
function usePoseChoice(pose) {
  if (choiceFor === pose) return;
  choiceFor = pose;
  setChoice(pointChoiceOf(pose));
  shownChoice = null; // Häkchen neu zeichnen
}

/** Auswahl „Ausrichten nach“ (Namen je nach Ansicht: von hinten Nacken statt Halsgrube). */
let shownChoice = null;
function renderPointChoice(back) {
  if (shownChoice === back) return;
  shownChoice = back;
  const names = pointNames(back);
  $('use').innerHTML =
    '<span class="hint">Ausrichten nach:</span>' +
    groupsFor(back)
      .map((k) => {
        const K = KEYS.find((x) => x.k == k);
        return `<label class="chk"><input type="checkbox" data-k="${k}" ${K.on ? 'checked' : ''}><span class="dot" style="background:${K.c}"></span>${names[k]}</label>`;
      })
      .join('') +
    `<span class="hint">${
      back
        ? 'Die Merkpunkte haben Vorrang. Fehlen sie, richtet die App nach den Schultern aus.'
        : 'Brustwarzen und Bauchnabel haben Vorrang. Fehlen sie, richtet die App nach den Schultern aus.'
    } Weitere Punkte zählen nur, wenn sie dazu passen.</span>`;
}

// ---------- Vollbild

/** Bühne auf Bildschirmgröße bringen (hochkant: gedreht, also Breite und Höhe getauscht) und die Canvas einpassen. */
function fitFullscreen() {
  const W = innerWidth, H = innerHeight;
  fs.rot = H > W;
  $('fs').classList.toggle('rot', fs.rot);
  const more = fsPoses().length > 1;
  $('fsHint').textContent = fs.rot
    ? `Handy quer halten (Oberseite nach links) · ${more ? 'wischen wechselt die Pose · ' : ''}doppelt tippen vergrößert`
    : matchMedia('(pointer: coarse)').matches
      ? `${more ? 'Wischen wechselt die Pose · ' : ''}doppelt tippen vergrößert`
      : `${more ? '← → wechselt die Pose · ' : ''}Doppelklick vergrößert · Esc schließt`;
  const sw = fs.rot ? H : W, sh = fs.rot ? W : H, st = $('fsStage');
  st.style.width = sw + 'px';
  st.style.height = sh + 'px';
  const cv = $('fsOut');
  if (!cv.width || !cv.height) return;
  const k = Math.min(sw / cv.width, sh / cv.height);
  cv.style.width = Math.floor(cv.width * k) + 'px';
  cv.style.height = Math.floor(cv.height * k) + 'px';
}

/** Posen mit Bildern, in der Reihenfolge der Reiter. */
const fsPoses = () => state.poses.filter((p) => entriesOf(p).length);

/** Titel und Pfeile im Vollbild zur aktuellen Pose. */
function fsNavUi() {
  const list = fsPoses(), i = list.indexOf(cmp.pose);
  $('fsTitle').innerHTML = list.length > 1 ? `${esc(cmp.pose)}<small>${i + 1} / ${list.length}</small>` : esc(cmp.pose);
  $('fsPrev').disabled = i <= 0;
  $('fsNext').disabled = i < 0 || i >= list.length - 1;
}

/** Zu Pose p wechseln. Die gewählten Termine gehen mit: Ausgewählt werden die Bilder der neuen
 *  Pose von denselben Tagen. Hat sie an keinem davon ein Bild, bleibt ihre eigene Auswahl. */
function switchPose(p) {
  const days = new Set(selectedEntries().map((e) => e.date));
  const same = entriesOf(p).filter((e) => days.has(e.date));
  if (same.length) cmp.selection.set(p, new Set(same.map((e) => e.id)));
  cmp.pose = p;
  stopPlay();
  zoom.reset();
  fs.zoom.reset();
  $('edS').hidden = true;
  renderCompare();
}

/** Im Vollbild zur vorigen (-1) oder nächsten (+1) Pose wechseln; am Ende bleibt es stehen. */
function fsStep(dir) {
  const list = fsPoses(), i = list.indexOf(cmp.pose), p = list[i + dir];
  if (!p) return;
  switchPose(p);
  fsNavUi();
  fitFullscreen();
}

/** Waagerecht wischen (nicht vergrößert) wechselt die Pose. Hochkant ist die Bühne gedreht:
 *  dann zählt die Bewegung entlang der Bildschirmhöhe. */
function attachSwipe(cv) {
  let start = null;
  cv.addEventListener('pointerdown', (e) => {
    start = e.isPrimary && fs.zoom.state.mag <= 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
  });
  cv.addEventListener('pointercancel', () => (start = null));
  cv.addEventListener('pointerup', (e) => {
    if (!start || fs.zoom.state.mag > 1) return (start = null);
    const sx = e.clientX - start.x, sy = e.clientY - start.y;
    const [along, across] = fs.rot ? [sy, -sx] : [sx, sy];
    const fast = performance.now() - start.t < 800;
    start = null;
    if (fast && Math.abs(along) > 50 && Math.abs(along) > 1.5 * Math.abs(across)) fsStep(along < 0 ? 1 : -1);
  });
}

function openFullscreen() {
  fs.open = true;
  fs.zoom.reset();
  $('fs').hidden = false;
  document.documentElement.style.overflow = 'hidden';
  fsNavUi();
  fitFullscreen();
  scheduleDraw();
}

function closeFullscreen() {
  if (!fs.open) return;
  fs.open = false;
  $('fs').hidden = true;
  document.documentElement.style.overflow = '';
  scheduleDraw();
}

export function initCompare() {
  fs.zoom = attachZoom($('fsOut'), () => fs.view, scheduleDraw, { rotated: () => fs.rot, scroll: false });
  $('fsOpen').addEventListener('click', openFullscreen);
  $('fsClose').addEventListener('click', closeFullscreen);
  $('fsPrev').addEventListener('click', () => fsStep(-1));
  $('fsNext').addEventListener('click', () => fsStep(1));
  attachSwipe($('fsOut'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeFullscreen();
    else if (fs.open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      fsStep(e.key === 'ArrowRight' ? 1 : -1);
    }
  });
  addEventListener('resize', () => fs.open && fitFullscreen());
  renderPointChoice(false);
  zoom = attachZoom($('out'), () => lastView, scheduleDraw);
  $('zoomReset').addEventListener('click', () => zoom.reset());
  $('use').addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    for (const K of KEYS) if (groupOf(K.k) === k) K.on = e.target.checked;
    setPointChoice(cmp.pose, currentChoice());
    scheduleDraw();
  });

  $('poseTabs').addEventListener('click', (e) => {
    const p = e.target.closest('button')?.dataset.p;
    if (!p || p === cmp.pose) return;
    switchPose(p);
  });
  $('strip').addEventListener('click', (e) => {
    const id = e.target.closest('button')?.dataset.id;
    if (!id) return;
    const sel = cmp.selection.get(cmp.pose);
    if (sel.has(id)) {
      if (sel.size > 1) sel.delete(id);
    } else sel.add(id);
    renderCompare();
  });
  document.querySelectorAll('[data-m]').forEach((b) =>
    b.addEventListener('click', () => {
      cmp.mode = b.dataset.m;
      document.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x == b));
      $('mixL').hidden = cmp.mode == 'side' || cmp.mode == 'time';
      $('mixT').textContent = cmp.mode == 'blend' ? 'Anteil neuester Termin' : 'Teilung';
      $('timeRow').hidden = cmp.mode != 'time';
      stopPlay();
      scheduleDraw();
    }),
  );
  for (const id of ['mix', 'zoom', 'rot', 'lines', 'tIdx']) $(id).addEventListener('input', scheduleDraw);
  $('play').addEventListener('click', togglePlay);
  $('warn').addEventListener('click', (e) => {
    const id = e.target.dataset.ed;
    if (id) emit('editor:open', { id });
  });
  $('openEd').addEventListener('click', () => {
    const L = selectedEntries();
    if (L.length) emit('editor:open', { id: L[0].id });
  });
  $('savePng').addEventListener('click', savePng);

  whenShown('cmp', renderCompare);
  on('data-changed', () => isShown('cmp') && renderCompare());
  on('compare:redraw', scheduleDraw);
  on('compare:focus', ({ pose }) => {
    cmp.pose = pose;
    cmp.selection.delete(pose);
  });
  on('pose:renamed', ({ from, to }) => {
    if (cmp.pose === from) cmp.pose = to;
    if (cmp.selection.has(from)) {
      cmp.selection.set(to, cmp.selection.get(from));
      cmp.selection.delete(from);
    }
  });
  on('pose:deleted', ({ pose }) => {
    cmp.selection.delete(pose);
    if (cmp.pose === pose) cmp.pose = null;
  });
}
