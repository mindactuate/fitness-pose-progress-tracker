// Aufnahme in der App: Kamera-Vorschau mit halbtransparenter Vorlage, Live-Prüfung des Ausschnitts
// (dieselben Körperteile und dieselbe Größe wie in der Vorlage), Selbstauslöser mit Signalton.
// Die Vorlage folgt auf Wunsch der Pose, die du gerade machst (nächster Nachbar wie beim Scan),
// und meldet mit Rahmen und Ton, wenn du sie triffst und lange genug hältst.
// Die fertige Aufnahme läuft durch denselben Scan wie ein geladenes Video.
//
// Zwei Schritte: Erst wird das Handy ausgerichtet (Wasserwaage aus den Lagesensoren, verglichen mit
// der Lage bei der letzten Aufnahme, dazu die Kanten des letzten Bildes), dann stellt sich die
// Person hin und trifft die Pose.

import { $, status, esc, isoDay, drawScaled, makeCanvas, shareOrDownload } from './util.js';
import { state, entriesOf, lastEntryOf, examplesOf, imageUrl, loadImage } from './store.js';
import { detect, isReady, partsInFrame, torsoInFrame, descriptor, distanceToExamples, BODY_PARTS } from './detect.js';
import { releaseVideo } from './video.js';
import { session } from './session.js';
import { handleFile } from './scan.js';
import { requestLevel, startLevel, stopLevel, currentTilt, compareTilt, uprightTarget } from './level.js';

const MAX_SECONDS = 180;
const LIVE_CHECK_MS = 400;
const LIVE_W = 480;
/** Schlüsselbild jede Sekunde: Sonst muss jeder Sprung bei „Im Video suchen“ bis zu 5 s Video dekodieren */
const KEYFRAME_MS = 1000;

/**
 * Live-Zuordnung der Pose (Abstände der Fingerabdrücke wie in scan.js):
 * Die Vorlage wechselt zur ähnlichsten Pose, wenn sie näher als SWITCH ist und das zwei Prüfungen
 * hintereinander bleibt. „Getroffen“ unter MATCH_ON, erst über MATCH_OFF wieder nicht (kein Flackern).
 * Nach HOLD_S Sekunden getroffen gilt die Pose als gehalten.
 */
export const LIVE = { SWITCH: 0.6, SWITCH_CHECKS: 2, MATCH_ON: 0.4, MATCH_OFF: 0.5, HOLD_S: 3 };
const AUTO = '*';

const cam = $('cam');
const liveCanvas = makeCanvas(1, 1);
let stream = null;
let facing = 'user';
let recorder = null;
let chunks = [];
let recStart = 0;
let recTimer = null;
let countdown = null;
let liveTimer = null;
let wakeLock = null;

export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.isSecureContext);

/** Bevorzugt MP4 (iOS, neuere Chrome), sonst WebM. */
const recordingType = () =>
  ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => {
    try {
      return MediaRecorder.isTypeSupported(t);
    } catch {
      return false;
    }
  }) || '';

// ---------- Vorlage

const posesWithImages = () => state.poses.filter((p) => entriesOf(p).length);
const posesWithExamples = () => state.poses.filter((p) => examplesOf(p).length);

/** Pose, deren letztes Bild gerade als Vorlage liegt ('' = keine). */
let ghostPose = '';
let tracker = null;

// ---------- Einstellungen (bleiben im Browser gespeichert)

const PREFS_KEY = 'pp-camera';
/** delay: Selbstauslöser in s · sound: Ton bei Treffer · opacity: Deckkraft der Vorlage in % · choice: von Hand gewählte Vorlage oder null · align: Schritt 1 (Handy ausrichten) zeigen */
const prefs = { delay: 10, sound: true, opacity: 35, choice: null, align: true };
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'));
} catch {}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

function showDelay() {
  for (const b of $('camDelay').querySelectorAll('button')) {
    const on = +b.dataset.d === prefs.delay;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  }
}

function toggleSettings(open = $('camSet').hidden) {
  $('camSet').hidden = !open;
  $('camSetBtn').setAttribute('aria-expanded', open);
}

function fillTemplates() {
  const withImages = posesWithImages();
  const sel = $('ghostSel');
  const auto = posesWithExamples().length > 0;
  sel.innerHTML =
    (auto ? `<option value="${AUTO}">Automatisch</option>` : '') +
    '<option value="">keine</option>' +
    withImages.map((p) => `<option>${esc(p)}</option>`).join('');
  const valid = prefs.choice != null && [...sel.options].some((o) => o.value === prefs.choice);
  sel.value = valid ? prefs.choice : auto ? AUTO : withImages[0] || '';
  $('ghostRow').hidden = !withImages.length;
  tracker = createPoseTracker();
  setGhost(sel.value === AUTO ? withImages[0] || '' : sel.value);
  showMatch(null);
}

function setGhost(pose) {
  ghostPose = pose;
  updateTemplate();
}

function updateTemplate() {
  const e = lastEntryOf(ghostPose);
  $('ghost').hidden = $('ghostL').hidden = !e;
  if (e) {
    const url = imageUrl(e);
    if ($('ghost').getAttribute('src') !== url) $('ghost').src = url;
  }
  $('ghost').style.opacity = $('ghostA').value / 100;
  analyseTemplate(e);
}

/**
 * Ausschnitt der Vorlage: welche Körperteile zu sehen sind und wie groß die Person ist.
 * {id, parts, torso (Rumpflänge in Pixeln), W, H} oder null (keine Vorlage, keine Person erkannt).
 */
let template = null;
async function analyseTemplate(e) {
  if (!e) return void (template = null);
  if (template?.id === e.id) return;
  template = { id: e.id, parts: null };
  const im = await loadImage(e);
  if (!im || template?.id !== e.id || !isReady()) return;
  let lm = null;
  try {
    lm = await detect(im);
  } catch {}
  if (template?.id !== e.id) return;
  const W = im.naturalWidth, H = im.naturalHeight;
  template = lm ? { id: e.id, parts: partsInFrame(lm), torso: torsoInFrame(lm, W, H) * H, W, H } : { id: e.id, parts: null };
}

/** Bei object-fit: contain dargestellte Größe eines Bildes von w×h Pixeln auf der Bühne (Faktor). */
function shownScale(w, h) {
  const r = $('stage').getBoundingClientRect();
  return Math.min(r.width / w, r.height / h) || 1;
}

/** Bereich der sichtbaren Körperteile in Worten, z. B. „Kopf bis Knie“. */
const range = (parts) => (parts.length > 1 ? `${parts[0]} bis ${parts.at(-1)}` : parts[0] || 'nichts');

/** Ausschnitt prüfen: {ok, text}. Mit Vorlage: dieselben Körperteile, ähnliche Größe. Ohne: mindestens Kopf bis Hüfte. */
export function fitMessage(lm, tpl, live) {
  const have = partsInFrame(lm);
  if (tpl?.parts) {
    const missing = tpl.parts.filter((p) => !have.includes(p));
    if (missing.length) return { ok: false, text: `${missing.join(', ')} nicht im Bild (in der Vorlage zu sehen): weiter zurück oder Handy anders stellen` };
    if (live && tpl.torso) {
      const size = (live.torso * live.scale) / (tpl.torso * tpl.scale);
      if (size > 1.1) return { ok: false, text: `Du bist ${Math.round((size - 1) * 100)} % größer als in der Vorlage: etwas weiter weg` };
      if (size < 1 / 1.1) return { ok: false, text: `Du bist ${Math.round((1 - size) * 100)} % kleiner als in der Vorlage: etwas näher ran` };
    }
    return { ok: true, text: `✓ Ausschnitt wie in der Vorlage (${range(tpl.parts)})` };
  }
  const need = BODY_PARTS.slice(0, 3).map(([n]) => n); // Kopf, Schultern, Hüfte
  const missing = need.filter((p) => !have.includes(p));
  if (missing.length) return { ok: false, text: `${missing.join(', ')} nicht im Bild: weiter zurück oder Handy anders stellen` };
  return { ok: true, text: `✓ Im Bild: ${range(have)}` };
}

/**
 * Verfolgt die Pose über die Live-Prüfungen. `update({dists, auto, current, now})`:
 *   dists   Map Pose → Abstand des Live-Fingerabdrucks zu ihren Beispielen (leer ohne Person)
 *   auto    Vorlage folgt der Pose
 *   current Pose der Vorlage
 *   now     Zeit in Sekunden
 * Ergebnis: {pose (Vorlage danach), d (Abstand zu ihr), match, held, events: ['switch'|'match'|'held'|'lost']}.
 */
export function createPoseTracker(opts = LIVE) {
  let pending = null, matched = false, since = 0, heldSent = false;
  return {
    update({ dists, auto, current, now }) {
      const events = [];
      let pose = current;
      if (auto && dists.size) {
        const [best, bd] = [...dists].reduce((a, b) => (b[1] < a[1] ? b : a));
        const cur = dists.get(current) ?? Infinity;
        if (best !== current && bd < opts.SWITCH && bd < cur) {
          pending = pending?.pose === best ? { pose: best, n: pending.n + 1 } : { pose: best, n: 1 };
          if (pending.n >= opts.SWITCH_CHECKS || !current) {
            pose = best;
            pending = null;
            events.push('switch');
          }
        } else pending = null;
      }
      const d = dists.get(pose) ?? Infinity;
      if (events.includes('switch') && matched) {
        matched = false; // neue Pose: Treffer neu ermitteln
        events.push('lost');
      }
      if (!matched && d < opts.MATCH_ON) {
        matched = true;
        since = now;
        heldSent = false;
        events.push('match');
      } else if (matched && !(d < opts.MATCH_OFF)) {
        matched = false;
        events.push('lost');
      }
      let held = false;
      if (matched && now - since >= opts.HOLD_S) {
        held = true;
        if (!heldSent) {
          heldSent = true;
          events.push('held');
        }
      }
      return { pose, d, match: matched, held, since, events };
    },
  };
}

/** Anzeige des Treffers: grüner Rahmen um die Bühne und ein Schild oben rechts. */
function showMatch(r) {
  const el = $('camPose');
  const on = !!(r && ghostPose && isFinite(r.d));
  el.hidden = !on;
  $('stage').classList.toggle('match', !!r?.match);
  $('stage').classList.toggle('held', !!r?.held);
  if (!on) return;
  const name = esc(ghostPose);
  el.className = r.held ? 'held' : r.match ? 'match' : '';
  // Bei langen Namen wird nur der Name gekürzt, der Zustand bleibt lesbar
  const state = r.held
    ? ' gehalten'
    : r.match
      ? ` · halten <b>${Math.max(1, Math.ceil(LIVE.HOLD_S - (performance.now() / 1000 - r.since)))}</b>`
      : ` · ${Math.round(Math.max(0, 1 - r.d / LIVE.SWITCH) * 100)} %`;
  el.innerHTML = `${r.match ? '<span>✓ </span>' : ''}<span class="n">${name}</span><span>${state}</span>`;
}

/** Kamerabild so groß wie der Platz zwischen den Leisten erlaubt, im Seitenverhältnis der Kamera. */
function layoutStage() {
  const w = cam.videoWidth || 9, h = cam.videoHeight || 16;
  const box = $('stagebox').getBoundingClientRect();
  if (!box.width || !box.height) return;
  const k = Math.min(box.width / w, box.height / h);
  $('stage').style.width = `${Math.floor(w * k)}px`;
  $('stage').style.height = `${Math.floor(h * k)}px`;
}
const stageObserver = window.ResizeObserver ? new ResizeObserver(layoutStage) : null;

// ---------- Schritt 1: Handy ausrichten

/** 'align' (Schritt 1) oder 'pose' (Schritt 2) */
let step = 'pose';
/** Lage, auf die ausgerichtet wird: {pitch, roll, saved} (saved: von der letzten Aufnahme) oder null */
let target = null;
/** Neuestes Bild: seine Kanten helfen beim Ausrichten */
let refEntry = null;
/** Lage beim Start der Aufnahme, wird mit den Bildern gespeichert */
let recTilt = null;
let levelOk = false;

const later = (a, b) => (a.date || '') > (b.date || '') || ((a.date || '') === (b.date || '') && (a.created || 0) > (b.created || 0));
const newest = (list) => list.reduce((a, e) => (!a || later(e, a) ? e : a), null);

/** Gibt es etwas zum Ausrichten? Ein früheres Bild oder (vermutlich) Lagesensoren. */
const canAlign = () => !!refEntry || (!!window.DeviceOrientationEvent && matchMedia('(pointer: coarse)').matches);

function alignReference() {
  refEntry = newest(state.entries);
  const withCam = newest(state.entries.filter((e) => e.cam));
  target = withCam ? { pitch: withCam.cam.pitch, roll: withCam.cam.roll, saved: true } : null;
  showEdges(refEntry);
}

/**
 * Kanten eines Bildes als durchsichtiges PNG (data-URL): helle Linien, wo sich die Helligkeit stark
 * ändert (Sobel), die stärksten 12 %. So sieht man Türrahmen, Wandkanten und Möbel des letzten Bildes.
 */
export function edgeImage(im, maxW = 360) {
  const c = drawScaled(im, maxW);
  const { width: w, height: h } = c;
  const ctx = c.getContext('2d');
  const px = ctx.getImageData(0, 0, w, h);
  const d = px.data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const mag = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
      const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
      const m = Math.min(255, Math.hypot(gx, gy) / 4);
      mag[i] = m;
      hist[m | 0]++;
    }
  // Schwelle: die stärksten 12 %, aber nicht in fast einfarbigen Bildern (dann zeigt es kaum Linien)
  let th = 255;
  for (let n = 0, want = 0.12 * w * h; th > 0 && n < want; th--) n += hist[th];
  th = Math.max(th, 24);
  for (let i = 0; i < w * h; i++) {
    const on = mag[i] > th;
    d[i * 4] = 90;
    d[i * 4 + 1] = 200;
    d[i * 4 + 2] = 255;
    d[i * 4 + 3] = on ? 230 : 0;
  }
  ctx.putImageData(px, 0, 0);
  return c.toDataURL('image/png');
}

let edgesId = null;
async function showEdges(e) {
  const el = $('camEdges');
  if (!e) {
    edgesId = null;
    el.hidden = true;
    el.removeAttribute('src');
    return;
  }
  if (edgesId === e.id) return void (el.hidden = false);
  edgesId = e.id;
  el.hidden = true;
  const im = await loadImage(e);
  if (!im || edgesId !== e.id) return;
  el.src = edgeImage(im);
  el.hidden = false;
}

function setStep(s) {
  step = s;
  $('stage').classList.toggle('align', s === 'align');
  if (s === 'align') {
    $('camPose').hidden = true;
    $('stage').classList.remove('match', 'held');
    tracker = createPoseTracker();
    levelOk = false;
    showAlign();
    status('Schritt 1: Handy ausrichten.');
  } else {
    $('camLevel').hidden = true;
    $('camFit').className = '';
    $('camFit').textContent = 'Keine Person erkannt';
    status('Schritt 2: Stell dich in die Pose.');
  }
  setRecordingUi('idle');
}

/** Meldung und Wasserwaage in Schritt 1. */
function showAlign() {
  if (step !== 'align' || recorder || countdown) return;
  const el = $('camFit'), lv = $('camLevel');
  el.hidden = false;
  const edges = refEntry ? ' · dann die blauen Linien an die Kanten bringen' : '';
  const now = currentTilt();
  if (!now) {
    lv.hidden = true;
    el.className = '';
    el.textContent = refEntry ? 'Schritt 1: Handy so stellen, dass die blauen Linien die Kanten im Bild decken' : 'Schritt 1: Handy fest und gerade aufstellen';
    return;
  }
  const r = compareTilt(now, target || uprightTarget(now));
  lv.hidden = false;
  lv.classList.toggle('ok', r.ok);
  lv.firstElementChild.style.transform = `rotate(${r.dr.toFixed(1)}deg)`;
  el.className = r.ok ? 'ok' : '';
  el.textContent = r.ok ? `✓ ${target ? 'Lage wie beim letzten Mal' : 'Handy steht gerade'}${edges}` : `Schritt 1: ${r.text}`;
  if (r.ok && !levelOk && $('camSound').checked) chime([880, 1320]);
  levelOk = r.ok;
}

let alignFrame = 0;
const onTilt = () => {
  if (alignFrame) return;
  alignFrame = requestAnimationFrame(() => {
    alignFrame = 0;
    showAlign();
  });
};

// ---------- Kamera

async function startStream() {
  stopStream();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    });
  } catch (err) {
    status('Kein Zugriff auf die Kamera' + (err?.name === 'NotAllowedError' ? ': Bitte erlaube den Zugriff in den Browser-Einstellungen.' : '.'), true);
    closeCamera();
    return false;
  }
  const settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
  // Frontkamera gespiegelt zeigen, wie ein Spiegel (die Aufnahme selbst bleibt ungespiegelt)
  $('stage').classList.toggle('mirror', (settings.facingMode || facing) === 'user');
  cam.srcObject = stream;
  try {
    await cam.play();
  } catch {}
  return true;
}

function stopStream() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  cam.srcObject = null;
}

async function openCamera() {
  if (session.scanning) return;
  const sensor = requestLevel(); // iOS fragt nur direkt nach dem Tipp
  try {
    audio().resume(); // Ton im Tipp freischalten (iOS), für die Treffer-Signale
  } catch {}
  $('res').hidden = $('fine').hidden = $('scan').hidden = true;
  releaseVideo();
  $('camS').hidden = false;
  document.body.classList.add('camon');
  toggleSettings(false);
  showDelay();
  $('camSound').checked = prefs.sound;
  $('ghostA').value = prefs.opacity;
  fillTemplates();
  $('camAlignOn').checked = prefs.align;
  alignReference();
  setStep(prefs.align && canAlign() ? 'align' : 'pose');
  sensor.then((ok) => ok && !$('camS').hidden && startLevel(onTilt));
  layoutStage();
  stageObserver?.observe($('stagebox'));
  $('camRecBtn').focus();
  if (!(await startStream())) return;
  try {
    wakeLock = await navigator.wakeLock?.request?.('screen'); // Bildschirm bleibt an
  } catch {}
  if (step === 'pose') status('Kamera bereit.');
  liveCheck();
}

/** Kamera schließen und alles freigeben. Eine laufende Aufnahme wird verworfen. */
export function closeCamera() {
  if (recorder && recorder.state !== 'inactive') {
    recorder.onstop = null;
    recorder.stop();
  }
  recorder = null;
  clearInterval(recTimer);
  clearInterval(countdown);
  clearTimeout(liveTimer);
  countdown = liveTimer = null;
  stopStream();
  stopLevel();
  const wasOpen = !$('camS').hidden;
  for (const id of ['camS', 'camCount', 'camRec', 'camFit', 'camPose', 'camLevel']) $(id).hidden = true;
  $('stage').classList.remove('match', 'held');
  document.body.classList.remove('camon');
  stageObserver?.disconnect();
  if (wasOpen) $('camOpen').focus({ preventScroll: true });
  try {
    wakeLock?.release();
  } catch {}
  wakeLock = null;
}

/**
 * Prüft gut zweimal pro Sekunde, auch während der Aufnahme: welche Pose du machst (Vorlage folgt,
 * Treffer-Signal) und vor der Aufnahme, ob der Ausschnitt passt.
 */
async function liveCheck() {
  clearTimeout(liveTimer);
  liveTimer = null;
  if ($('camS').hidden || !stream) return;
  if (step === 'align') {
    showAlign(); // auch ohne Lagesensoren (dann kommt kein deviceorientation)
    liveTimer = setTimeout(liveCheck, LIVE_CHECK_MS);
    return;
  }
  if (isReady() && cam.videoWidth) {
    let lm = null;
    try {
      lm = await detect(drawScaled(cam, LIVE_W, liveCanvas));
    } catch {}
    if ($('camS').hidden) return;

    // Welche Pose? Abstand zu den gespeicherten Beispielen jeder Pose
    const dists = new Map();
    if (lm) {
      const d = descriptor(lm);
      for (const p of posesWithExamples()) dists.set(p, distanceToExamples(d, examplesOf(p)));
    }
    const auto = $('ghostSel').value === AUTO;
    const r = tracker.update({ dists, auto, current: ghostPose, now: performance.now() / 1000 });
    if (r.pose !== ghostPose) setGhost(r.pose);
    const quiet = !!countdown; // der Selbstauslöser piept selbst
    if (!quiet && $('camSound').checked) {
      if (r.events.includes('match')) chime([660, 990]);
      if (r.events.includes('held')) chime([990, 1320, 1760]);
    }
    if (r.events.includes('match') && navigator.vibrate && $('camSound').checked) {
      try {
        navigator.vibrate(60);
      } catch {}
    }
    showMatch(lm ? r : null);

    // Ausschnitt nur vor der Aufnahme (währenddessen steht dort die Aufnahmezeit)
    const el = $('camFit');
    if (!recorder && !countdown) {
      el.hidden = false;
      const W = cam.videoWidth, H = cam.videoHeight;
      const tpl = !$('ghost').hidden && template?.parts ? { ...template, scale: shownScale(template.W, template.H) } : null;
      const msg = lm ? fitMessage(lm, tpl, { torso: torsoInFrame(lm, W, H) * H, scale: shownScale(W, H) }) : null;
      el.className = msg?.ok ? 'ok' : '';
      el.textContent = msg ? msg.text : 'Keine Person erkannt';
    }
  }
  liveTimer = setTimeout(liveCheck, LIVE_CHECK_MS);
}

// ---------- Ton

let audioCtx = null;
const audio = () => audioCtx || (audioCtx = new (window.AudioContext || window.webkitAudioContext)());
function beep(freq = 880, ms = 180, at = 0) {
  try {
    const C = audio(), o = C.createOscillator(), g = C.createGain();
    const t0 = C.currentTime + at;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.15, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + ms / 1000);
    o.connect(g).connect(C.destination);
    o.start(t0);
    o.stop(t0 + ms / 1000);
  } catch {}
}
/** Kurze aufsteigende Tonfolge: zwei Töne = getroffen, drei = gehalten. */
const chime = (freqs) => freqs.forEach((f, i) => beep(f, 140, i * 0.11));

// ---------- Aufnahme

/** Auslöser und Leisten je nach Zustand: 'idle' (bereit), 'count' (Selbstauslöser läuft), 'rec' (Aufnahme). */
const SHUTTER = { align: 'Weiter zur Pose', idle: 'Aufnahme starten', count: 'Abbrechen', rec: 'Stoppen und auswerten' };
function setRecordingUi(mode) {
  const b = $('camRecBtn');
  const label = SHUTTER[mode === 'idle' && step === 'align' ? 'align' : mode];
  $('camRecL').textContent = label;
  b.setAttribute('aria-label', label);
  b.classList.toggle('next', mode === 'idle' && step === 'align');
  b.classList.toggle('rec', mode === 'rec');
  b.classList.toggle('wait', mode === 'count');
  $('camFlip').disabled = $('camSetBtn').disabled = $('camAlign').disabled = mode !== 'idle';
  $('camAlign').classList.toggle('off', step === 'align' || !canAlign());
  if (mode !== 'idle') toggleSettings(false);
}

function onRecordButton() {
  if (countdown) {
    clearInterval(countdown);
    countdown = null;
    $('camCount').hidden = true;
    setRecordingUi('idle');
    status('Selbstauslöser abgebrochen.');
    return;
  }
  if (recorder) return recorder.stop();
  if (step === 'align') return setStep('pose');
  if (!stream) return;
  try {
    audio().resume(); // Ton im Klick freischalten (iOS)
  } catch {}
  let n = prefs.delay;
  if (!n) return startRecording();
  $('camFit').hidden = true;
  $('camCount').hidden = false;
  $('camCount').textContent = n;
  setRecordingUi('count');
  countdown = setInterval(() => {
    n--;
    if (n > 0) {
      $('camCount').textContent = n;
      if (n <= 3) beep(660, 120);
      return;
    }
    clearInterval(countdown);
    countdown = null;
    $('camCount').hidden = true;
    startRecording();
  }, 1000);
}

function startRecording() {
  const type = recordingType();
  const opts = { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8e6, videoKeyFrameIntervalDuration: KEYFRAME_MS };
  try {
    recorder = new MediaRecorder(stream, opts);
  } catch {
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      status('Aufnehmen wird von diesem Browser nicht unterstützt.', true);
      return;
    }
  }
  chunks = [];
  recorder.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
  recorder.onstop = finishRecording;
  recorder.start(1000);
  recStart = performance.now();
  recTilt = currentTilt();
  beep(1040, 300);
  $('camFit').hidden = true;
  $('camRec').hidden = false;
  setRecordingUi('rec');
  const tick = () => {
    const t = Math.floor((performance.now() - recStart) / 1000);
    $('camRec').textContent = `● ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    if (t >= MAX_SECONDS) recorder?.stop();
  };
  tick();
  recTimer = setInterval(tick, 500);
  status('Aufnahme läuft. Halte jede Pose etwa 3 Sekunden.');
}

/** Dateiname mit Datum und Uhrzeit, z. B. Aufnahme-2026-12-18-0915.mp4 */
const recordingName = (d, ext) => `Aufnahme-${isoDay(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.${ext}`;

async function finishRecording() {
  clearInterval(recTimer);
  const type = (recorder?.mimeType || recordingType() || 'video/webm').split(';')[0];
  recorder = null;
  const blob = new Blob(chunks, { type });
  chunks = [];
  closeCamera();
  if (!blob.size) {
    status('Die Aufnahme ist leer.', true);
    return;
  }
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  const now = new Date();
  await handleFile(new File([blob], recordingName(now, ext), { type, lastModified: now.getTime() }), { recorded: true, tilt: recTilt });
}

// ---------- Ereignisse

export function initCamera() {
  $('camOpen').hidden = !canRecord();
  $('camOpen').addEventListener('click', openCamera);
  $('camClose').addEventListener('click', () => {
    closeCamera();
    status('Bereit.');
  });
  $('camFlip').addEventListener('click', async () => {
    facing = facing === 'user' ? 'environment' : 'user';
    await startStream();
  });
  $('camRecBtn').addEventListener('click', onRecordButton);
  $('camAlign').addEventListener('click', () => setStep('align'));
  $('camAlignOn').addEventListener('change', () => {
    prefs.align = $('camAlignOn').checked;
    savePrefs();
  });
  $('camSetBtn').addEventListener('click', () => toggleSettings());
  $('camDelay').addEventListener('click', (e) => {
    const d = e.target.closest('[data-d]')?.dataset.d;
    if (d == null) return;
    prefs.delay = +d;
    savePrefs();
    showDelay();
  });
  $('camSound').addEventListener('change', () => {
    prefs.sound = $('camSound').checked;
    savePrefs();
  });
  // Esc schließt erst die Einstellungen, dann die Kamera (nicht während einer Aufnahme)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || $('camS').hidden) return;
    if (!$('camSet').hidden) return toggleSettings(false);
    if (recorder || countdown) return;
    closeCamera();
    status('Bereit.');
  });
  $('ghostSel').addEventListener('change', () => {
    tracker = createPoseTracker();
    const v = (prefs.choice = $('ghostSel').value);
    savePrefs();
    setGhost(v === AUTO ? ghostPose || posesWithImages()[0] || '' : v);
    showMatch(null);
  });
  $('ghostA').addEventListener('input', () => {
    prefs.opacity = +$('ghostA').value;
    savePrefs();
    updateTemplate();
  });
  // Aufnahme sichern: auf dem Handy über das Teilen-Menü („Video sichern“), sonst als Download
  $('recSave').addEventListener('click', async () => {
    const f = session.recorded;
    if (!f) return;
    const ok = await shareOrDownload(f.name, f);
    status(ok ? `Video „${f.name}“ gespeichert.` : 'Das Video ließ sich hier nicht speichern.', !ok);
  });
  addEventListener('resize', () => !$('camS').hidden && layoutStage());
  cam.addEventListener('loadedmetadata', layoutStage);
  cam.addEventListener('resize', layoutStage);
}
