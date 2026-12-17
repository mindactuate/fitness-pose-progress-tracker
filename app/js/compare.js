// Ansicht „Vergleichen“: Termine einer Pose auswählen und ausgerichtet anzeigen
// (nebeneinander, Wischen, Überblenden, Verlauf), Hinweise zur Ausrichtung, PNG sichern.

import { $, status, esc, fmtDate, fmtSeconds, fmtNum, mid, shareOrDownload } from './util.js';
import { state, entriesOf, thumbUrl } from './store.js';
import { KEYS, render, matrixOf, hasAdjustment } from './align.js';
import { on, emit } from './events.js';
import { whenShown, isShown } from './views.js';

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
  const opts = renderOptions();
  const r = await render($('out'), list, ref, how, opts);
  if (seq !== drawSeq) return; // inzwischen neuer Auftrag
  showWarnings(L, ref, r.fr, opts.rotate);
  showTransformText(list[0], ref, r.fr, opts.rotate);
  $('shot').hidden = true;
  emit('compare:drawn');
}

/** Hinweise, wenn ein Termin vermutlich anders aufgenommen wurde. */
function showWarnings(L, ref, fr, rotate) {
  const headRatio = (e) => {
    const P = e.pts, s = mid(P.ls, P.rs), h = mid(P.lh, P.rh);
    return (s[1] - P.nose[1]) / Math.hypot(h[0] - s[0], h[1] - s[1]);
  };
  const warnings = [];
  for (const e of L) {
    if (e === ref) continue;
    const { F } = matrixOf(e, ref, fr, rotate);
    const why = [];
    if (e.lens && ref.lens && e.lens !== ref.lens) why.push('andere Kamera oder anderes Objektiv');
    const rr = headRatio(e) / headRatio(ref);
    if (Math.abs(rr - 1) > 0.12) why.push(`Kopf-Rumpf-Verhältnis weicht ${Math.round(Math.abs(rr - 1) * 100)} % ab (Kamera stand vermutlich anders)`);
    if (F.rms > 0.05 * fr.T) why.push(`Punkte passen nach der Ausrichtung schlecht (Ø ${fmtNum((F.rms / fr.T) * 100, 0)} % der Rumpflänge)`);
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
  const { F } = matrixOf(o, ref, fr, rotate);
  $('tx').textContent =
    `${fmtDate(o.date)} → ${fmtDate(ref.date)}: Skalierung ×${fmtNum(F.s, 3)} · Drehung ${fmtNum((F.th * 180) / Math.PI, 1)}° · ` +
    `Verschiebung ${fmtNum(F.tx, 0)} / ${fmtNum(F.ty, 0)} px · Restabweichung ${fmtNum(F.rms, 0)} px bei Rumpflänge ${fmtNum(fr.T, 0)} px` +
    (hasAdjustment(o) ? ' · mit Feinkorrektur' : '') +
    '.';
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
    const ok = blob && (await shareOrDownload('Koerper-Verlauf.png', blob));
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

export function initCompare() {
  $('use').innerHTML =
    '<span class="hint">Ausrichten nach:</span>' +
    [['nose', 'Kopf'], ['ls', 'Schultern'], ['navel', 'Bauchnabel'], ['lh', 'Hüfte']]
      .map(([k, name]) => {
        const K = KEYS.find((x) => x.k == k);
        return `<label class="chk"><input type="checkbox" data-k="${k}" ${K.on ? 'checked' : ''}><span class="dot" style="background:${K.c}"></span>${name}</label>`;
      })
      .join('');
  $('use').addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    const group = k == 'ls' ? ['ls', 'rs'] : k == 'lh' ? ['lh', 'rh'] : [k];
    for (const K of KEYS) if (group.includes(K.k)) K.on = e.target.checked;
    scheduleDraw();
  });

  $('poseTabs').addEventListener('click', (e) => {
    const p = e.target.closest('button')?.dataset.p;
    if (!p) return;
    cmp.pose = p;
    stopPlay();
    $('edS').hidden = true;
    renderCompare();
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
