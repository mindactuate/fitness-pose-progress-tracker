// Vorschläge prüfen, Bild selbst im Video wählen und die Auswahl speichern.

import { $, status, esc, fmtSeconds, uid, plural, dataUrlToBlob } from './util.js';
import { state, entriesOf, lastEntryOf, thumbUrl, putEntry, addPose, reload, blobToStored } from './store.js';
import { session, resetSession, pickOf } from './session.js';
import { video, seek, placeVideo, releaseVideo, frameTime } from './video.js';
import { captureFrame } from './frames.js';
import { POINTS_VERSION } from './upgrade.js';
import { emit, on } from './events.js';
import { show, whenShown } from './views.js';

/** Schritt der Bild-Tasten (ein Videobild bei 60 Bildern/s) */

/**
 * Status einer Pose im aktuellen Video:
 *   ok    = Bild gewählt und sicher (gute Übereinstimmung, selbst gewählt oder angetippt)
 *   check = bitte prüfen (nur grobe Regel ohne gespeicherte Beispiele, oder Vorschläge ohne Auswahl)
 *   none  = nichts gefunden
 */
export function poseState(P) {
  const c = P.cands[P.sel];
  if (c) return c.custom || P.touched || (!c.rule && c.score < 0.4) ? 'ok' : 'check';
  return P.cands.length && !P.touched ? 'check' : 'none';
}

const BADGE = {
  ok: '<span class="badge ok">✓ sicher</span>',
  check: '<span class="badge check">Bitte prüfen</span>',
  none: '<span class="badge">Nicht gefunden</span>',
  skip: '<span class="badge">Wird nicht gespeichert</span>',
};

/** Beschriftung einer Kachel in zwei Zeilen: Zeitpunkt (fett), darunter Übereinstimmung bzw. Herkunft. */
const candLabel = (c) =>
  `<b>${c.t != null ? fmtSeconds(c.t) : 'Foto'}</b> ` +
  (c.custom ? 'selbst gewählt' : c.rule ? 'Vorschlag' : `${Math.round(Math.max(0, 1 - c.score / 0.6) * 100)} %`);

/**
 * Eine Zeile je Pose, immer gleich aufgebaut: Kopf (letztes Bild, Name, bisherige Bilder, Status),
 * darunter die Vorschläge und zwei schlanke Knöpfe (selbst im Video wählen, nicht speichern).
 */
function poseRow(p, counts) {
  const P = pickOf(p);
  const n = entriesOf(p).length, last = lastEntryOf(p), st = poseState(P);
  counts[st]++;
  const photo = session.source?.image;
  const skipped = P.cands.length > 0 && P.sel === -1 && P.touched;
  const cls = st === 'check' ? ' check' : skipped ? ' skip' : !P.cands.length ? ' empty' : '';
  const before = n ? plural(n, 'Bild', 'Bilder') + ' bisher' : 'noch kein Bild';
  // Ohne Vorschläge eine kompakte Zeile: Status als Text unter dem Namen, Knopf rechts daneben
  const head =
    `<div class="phead">${last ? `<img class="refimg" src="${thumbUrl(last)}" alt="">` : '<span class="refimg"></span>'}` +
    `<div class="pname"><h3>${esc(p)}</h3><small>${P.cands.length ? before : 'Nicht gefunden' + (n ? ` · ${before}` : '')}</small></div>` +
    `${P.cands.length ? BADGE[skipped ? 'skip' : st] : ''}</div>`;
  const tiles = P.cands
    .map(
      (c, i) =>
        `<button class="tile${P.sel === i ? ' sel' : ''}" data-p="${esc(p)}" data-i="${i}" aria-pressed="${P.sel === i}">` +
        `<img src="${c.thumb}" alt=""><span>${candLabel(c)}</span></button>`,
    )
    .join('');
  const acts = [
    photo ? '' : `<button data-own="${esc(p)}">Im Video suchen</button>`,
    P.cands.length ? `<button data-none="${esc(p)}" aria-pressed="${skipped}"${skipped ? ' class="on"' : ''}>Nicht speichern</button>` : '',
  ].join('');
  return `<div class="prow2${cls}" data-row="${esc(p)}">${head}${tiles ? `<div class="scroll">${tiles}</div>` : ''}${acts ? `<div class="pact">${acts}</div>` : ''}</div>`;
}

export function showReview() {
  $('res').hidden = false;
  const counts = { ok: 0, check: 0, none: 0 };
  $('poseRows').innerHTML = state.poses.map((p) => poseRow(p, counts)).join('');

  const n = selectedCount();
  $('sum').innerHTML = [
    `<b>${n} von ${plural(state.poses.length, 'Pose', 'Posen')} ausgewählt</b>`,
    counts.check ? `<span class="badge check">${counts.check} bitte prüfen</span>` : '',
    !counts.check && n ? '<span class="badge ok">alles klar, einfach speichern</span>' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const found = [...session.picks.values()].some((P) => P.cands.length);
  $('resHint').textContent = counts.check
    ? 'Gelb markierte Posen kurz prüfen: das passende Bild antippen.'
    : found
      ? 'Ein anderes Bild antippen, um die Auswahl zu ändern.'
      : session.source?.image
        ? 'Keine Pose erkannt.'
        : 'Keine Pose erkannt. Suche die Bilder selbst im Video.';

  $('extraS').hidden = !session.extras.length;
  $('extraRows').innerHTML = session.extras
    .map(
      (x, i) =>
        `<div class="tile extra"><img src="${x.c.thumb}" alt=""><span>${x.c.t != null ? fmtSeconds(x.c.t) : 'Foto'}</span>` +
        `<input type="text" data-xi="${i}" enterkeyhint="done" placeholder="Name" aria-label="Name der neuen Pose">` +
        `<button data-xadd="${i}">Als neue Pose</button></div>`,
    )
    .join('');
  $('addOwn').hidden = !!session.source?.image;
  $('saveSel').textContent = n ? `Auswahl speichern (${plural(n, 'Pose', 'Posen')})` : 'Auswahl speichern';
}

const selectedCount = () => [...session.picks.values()].filter((x) => x.sel >= 0).length;

const rowOf = (pose) => [...$('poseRows').querySelectorAll('[data-row]')].find((r) => r.dataset.row === pose);

// ---------- Bild selbst im Video wählen

let fineFor = null;

function openFine(target) {
  if (!session.source || session.source.image) return;
  placeVideo('fine');
  video.controls = false; // gespult wird mit Wischen und Regler; die eingebauten Knöpfe kämen dem in die Quere
  fineFor = target;
  $('fine').hidden = false;
  $('fineNameRow').hidden = !target.isNew;
  $('fineName').value = '';
  $('fineH').textContent = target.isNew ? 'Neue Pose im Video wählen' : `Bild wählen für „${target.pose}“`;
  const P = target.pose && session.picks.get(target.pose), c = P?.cands[P.sel];
  seek(c?.t != null ? c.t : video.currentTime || 0).then(updateFine);
  $('fine').scrollIntoView({ block: 'start' });
}

function closeFine() {
  $('fine').hidden = true;
  fineFor = null;
  swipe = scrub.target = scrub.sent = null;
  placeVideo('scan');
  video.controls = true;
}

function updateFine() {
  const t = video.currentTime || 0;
  $('fineT').textContent = fmtSeconds(t);
  if (scrub.target == null) $('fineR').value = t; // beim Ziehen nicht unter dem Finger zurückspringen
}

// ---------- Spulen (Regler und Wischen auf dem Video)

/**
 * Beim Ziehen kommen viel mehr Positionen, als das Video anspringen kann. Jeder neue Sprung bricht
 * den vorigen ab, und auf dem Handy erscheint dann gar kein Bild mehr. Deshalb läuft immer nur ein
 * Sprung; ist er fertig, geht es direkt zur zuletzt gewünschten Stelle.
 */
/**
 * target: zuletzt gewünschte Stelle · sent: Stelle, die gerade angesprungen wird.
 * Verglichen wird mit `sent`, nicht mit video.currentTime: Safari meldet nach dem Sprung die Zeit des
 * angezeigten Bildes (etwa 6,5667 statt 6,57). Ein Vergleich damit sprang endlos an dieselbe Stelle,
 * und auf dem iPhone kam beim Spulen kein Bild mehr.
 */
const scrub = { target: null, sent: null, busy: false, timer: 0 };
/** Einmal über die ganze Breite des Videos wischen = so viele Sekunden */
const SWIPE_SECONDS = 6;

export function scrubTo(t) {
  if (!session.source) return;
  t = Math.max(0, Math.min(session.source.duration - 0.001, t));
  scrub.target = t;
  $('fineT').textContent = fmtSeconds(t);
  $('fineR').value = t;
  if (!scrub.busy) jump();
}

function jump() {
  scrub.busy = true;
  scrub.sent = scrub.target;
  video.currentTime = scrub.sent;
  clearTimeout(scrub.timer);
  scrub.timer = setTimeout(scrubDone, 1500); // manche Browser melden „seeked“ nicht
}

function scrubDone() {
  if (!scrub.busy) return;
  // Während des Sprungs weitergezogen: gleich zur neuen Stelle
  if (scrub.target != null && scrub.target !== scrub.sent) return jump();
  clearTimeout(scrub.timer);
  scrub.busy = false;
  scrub.target = scrub.sent = null;
  updateFine();
}

let swipe = null;
function onSwipeStart(e) {
  if (!fineFor || (e.pointerType === 'mouse' && e.button !== 0)) return;
  swipe = { x: e.clientX, t: scrub.target ?? video.currentTime ?? 0, id: e.pointerId };
  try {
    $('vslot').setPointerCapture(e.pointerId);
  } catch {}
}
function onSwipeMove(e) {
  if (!swipe || e.pointerId !== swipe.id) return;
  const w = $('vslot').clientWidth || 1;
  const span = Math.min(SWIPE_SECONDS, session.source?.duration || SWIPE_SECONDS);
  scrubTo(swipe.t + ((e.clientX - swipe.x) / w) * span);
  e.preventDefault();
}
const onSwipeEnd = () => (swipe = null);

async function takeFine() {
  if (!fineFor) return;
  let name = fineFor.pose;
  if (fineFor.isNew) {
    name = $('fineName').value.trim();
    if (!name) {
      $('fineName').focus();
      status('Gib der neuen Pose einen Namen.', true);
      return;
    }
    await addPose(name);
  }
  $('fineTake').disabled = true;
  status('Übernehme Bild …');
  const c = await captureFrame(scrub.target ?? video.currentTime, session.source.duration, false);
  c.custom = true;
  c.score = 0;
  const P = pickOf(name);
  P.cands.unshift(c);
  P.sel = 0;
  $('fineTake').disabled = false;
  closeFine();
  showReview();
  status(`Bild für „${name}“ übernommen.`);
  rowOf(name)?.scrollIntoView({ block: 'center' });
}

// ---------- Speichern

async function saveSelection() {
  const msg = (t, isError) => {
    $('saveMsg').textContent = t;
    status(t, isError);
  };
  const take = [...session.picks.entries()].filter(([, P]) => P.sel >= 0).map(([p, P]) => [p, P.cands[P.sel]]);
  if (!take.length) {
    msg('Wähle zuerst bei mindestens einer Pose ein Bild.', true);
    return;
  }
  $('saveSel').disabled = true;
  msg('Speichere …');
  let memOnly = false;
  try {
    for (const [pose, c] of take) {
      const e = {
        id: uid(),
        pose,
        date: $('date').value || '',
        created: Date.now(),
        img: await blobToStored(c.blob),
        thumb: await blobToStored(dataUrlToBlob(c.thumb)),
        W: c.W,
        H: c.H,
        pts: c.pts,
        pv: c.pv,
        view: c.view,
        ptsV: POINTS_VERSION,
        desc: c.d,
        src: session.source?.file?.name || '',
        t: c.t,
        lens: session.lens,
        adj: { s: 1, dx: 0, dy: 0, r: 0 },
        // Lage des Handys bei der Aufnahme: Ziel für Schritt 1 beim nächsten Mal
        ...(session.tilt ? { cam: { pitch: +session.tilt.pitch.toFixed(1), roll: +session.tilt.roll.toFixed(1) } } : {}),
      };
      try {
        await putEntry(e);
      } catch {
        memOnly = true;
      }
    }
  } catch (err) {
    msg('Fehler beim Speichern: ' + (err?.message || err), true);
    $('saveSel').disabled = false;
    return;
  }
  $('saveSel').disabled = false;
  $('saveMsg').textContent = '';
  $('res').hidden = $('scan').hidden = $('fine').hidden = true;
  resetSession();
  session.source = session.recorded = null;
  releaseVideo();
  await reload();
  emit('compare:focus', { pose: take[0][0] });
  show('cmp');
  status(
    memOnly
      ? `${take.length} Bild(er) übernommen, aber nur bis zum Schließen: Dauerhaft speichern ging hier nicht. Speichere unter „Posen & Daten“ eine Sicherung.`
      : `${take.length} Bild(er) gespeichert.`,
    memOnly,
  );
}

// ---------- Ereignisse

export function initReview() {
  $('poseRows').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.own) return openFine({ pose: b.dataset.own });
    const P = session.picks.get(b.dataset.p ?? b.dataset.none);
    if (!P) return;
    // „Nicht speichern“ schaltet um; nochmal tippen nimmt wieder den ersten Vorschlag
    if (b.dataset.none != null) P.sel = P.sel === -1 && P.touched ? 0 : -1;
    else P.sel = +b.dataset.i;
    P.touched = true;
    showReview();
  });

  // Gehaltene Pose ohne Zuordnung als (neue oder vorhandene) Pose übernehmen
  $('extraRows').addEventListener('click', async (e) => {
    const i = e.target.dataset.xadd;
    if (i == null) return;
    const input = $('extraRows').querySelector(`[data-xi="${i}"]`);
    const name = input.value.trim();
    if (!name) {
      input.focus();
      status('Gib der neuen Pose einen Namen.', true);
      return;
    }
    const x = session.extras[+i];
    await addPose(name);
    const P = pickOf(name);
    Object.assign(x.c, { custom: false, score: 0, rule: true });
    P.cands.unshift(x.c);
    P.sel = 0;
    session.extras.splice(+i, 1);
    showReview();
    status(`Pose „${name}“ angelegt.`);
  });

  $('fineR').addEventListener('input', (e) => scrubTo(+e.target.value));
  const slot = $('vslot');
  slot.addEventListener('pointerdown', onSwipeStart);
  slot.addEventListener('pointermove', onSwipeMove);
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) slot.addEventListener(ev, onSwipeEnd);
  document.querySelectorAll('[data-step]').forEach((b) =>
    b.addEventListener('click', () => {
      const now = scrub.target ?? video.currentTime ?? 0;
      const step = b.dataset.step;
      // ±1 Bild: genau ein Videobild weiter, in der Mitte des Bildes (sonst landet man je nach
      // Browser auf dem vorherigen); ±1 s: eine Sekunde
      const t = step.endsWith('f') ? frameTime(now, step[0] === '+' ? 1 : -1) : now + (step[0] === '+' ? 1 : -1);
      scrubTo(t);
    }),
  );
  video.addEventListener('seeked', () => (scrub.busy ? scrubDone() : updateFine()));
  $('fineCancel').addEventListener('click', closeFine);
  $('fineTake').addEventListener('click', takeFine);
  $('addOwn').addEventListener('click', () => openFine({ isNew: true }));
  $('saveSel').addEventListener('click', saveSelection);

  whenShown('add', () => {
    if (!$('res').hidden) showReview();
  });
  // Umbenennen oder Löschen auf „Posen & Daten“, während Vorschläge offen sind
  on('pose:renamed', ({ from, to }) => {
    if (session.picks.has(from)) {
      session.picks.set(to, session.picks.get(from));
      session.picks.delete(from);
    }
    if (fineFor?.pose === from) {
      fineFor.pose = to;
      $('fineH').textContent = `Bild wählen für „${to}“`;
    }
  });
  on('pose:deleted', ({ pose }) => {
    session.picks.delete(pose);
    if (fineFor?.pose === pose) closeFine();
  });
}
