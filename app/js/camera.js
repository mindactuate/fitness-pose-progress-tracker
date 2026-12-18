// Aufnahme in der App: Kamera-Vorschau mit halbtransparenter Vorlage (letztes Bild einer Pose),
// Live-Prüfung des Ausschnitts (dieselben Körperteile und dieselbe Größe wie in der Vorlage),
// Selbstauslöser mit Signalton.
// Die fertige Aufnahme läuft durch denselben Scan wie ein geladenes Video.

import { $, status, esc, isoDay } from './util.js';
import { state, entriesOf, lastEntryOf, imageUrl, loadImage } from './store.js';
import { detect, isReady, partsInFrame, torsoInFrame, BODY_PARTS } from './detect.js';
import { releaseVideo } from './video.js';
import { session } from './session.js';
import { handleFile } from './scan.js';

const MAX_SECONDS = 180;
const FIT_CHECK_MS = 500;

const cam = $('cam');
let stream = null;
let facing = 'user';
let recorder = null;
let chunks = [];
let recStart = 0;
let recTimer = null;
let countdown = null;
let fitTimer = null;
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

function fillTemplates() {
  const withImages = state.poses.filter((p) => entriesOf(p).length);
  const sel = $('ghostSel'), current = sel.value;
  sel.innerHTML = '<option value="">keine</option>' + withImages.map((p) => `<option>${esc(p)}</option>`).join('');
  sel.value = withImages.includes(current) ? current : withImages[0] || '';
  $('ghostRow').hidden = !withImages.length;
  updateTemplate();
}

function updateTemplate() {
  const e = lastEntryOf($('ghostSel').value);
  $('ghost').hidden = $('ghostL').hidden = !e;
  if (e) $('ghost').src = imageUrl(e);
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

function layoutStage() {
  const w = cam.videoWidth, h = cam.videoHeight;
  if (!w || !h) return;
  const stage = $('stage');
  stage.style.aspectRatio = `${w}/${h}`;
  // So hoch wie möglich, aber Navigation und Aufnahme-Knopf müssen daneben auf den Bildschirm passen
  stage.style.width = `min(100%, calc(min(58vh, 100svh - 230px) * ${w / h}))`;
}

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
  $('res').hidden = $('fine').hidden = $('scan').hidden = true;
  releaseVideo();
  $('camS').hidden = false;
  fillTemplates();
  setRecordingUi(false);
  if (!(await startStream())) return;
  try {
    wakeLock = await navigator.wakeLock?.request?.('screen'); // Bildschirm bleibt an
  } catch {}
  $('camS').scrollIntoView({ block: 'start' });
  status('Kamera bereit.');
  checkFit();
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
  clearTimeout(fitTimer);
  countdown = fitTimer = null;
  stopStream();
  for (const id of ['camS', 'camCount', 'camRec', 'camFit']) $(id).hidden = true;
  try {
    wakeLock?.release();
  } catch {}
  wakeLock = null;
}

/** Prüft zweimal pro Sekunde den Ausschnitt (nur vor der Aufnahme). */
async function checkFit() {
  clearTimeout(fitTimer);
  fitTimer = null;
  if ($('camS').hidden || !stream) return;
  if (isReady() && !recorder && !countdown && cam.videoWidth) {
    let lm = null;
    try {
      lm = await detect(cam);
    } catch {}
    if ($('camS').hidden) return;
    const el = $('camFit');
    el.hidden = false;
    const W = cam.videoWidth, H = cam.videoHeight;
    const tpl = !$('ghost').hidden && template?.parts ? { ...template, scale: shownScale(template.W, template.H) } : null;
    const msg = lm ? fitMessage(lm, tpl, { torso: torsoInFrame(lm, W, H) * H, scale: shownScale(W, H) }) : null;
    el.className = msg?.ok ? 'ok' : '';
    el.textContent = msg ? msg.text : 'Keine Person erkannt';
  }
  fitTimer = setTimeout(checkFit, FIT_CHECK_MS);
}

// ---------- Ton

let audioCtx = null;
const audio = () => audioCtx || (audioCtx = new (window.AudioContext || window.webkitAudioContext)());
function beep(freq = 880, ms = 180) {
  try {
    const C = audio(), o = C.createOscillator(), g = C.createGain();
    o.frequency.value = freq;
    g.gain.value = 0.15;
    o.connect(g).connect(C.destination);
    o.start();
    o.stop(C.currentTime + ms / 1000);
  } catch {}
}

// ---------- Aufnahme

function setRecordingUi(on) {
  $('camRecBtn').textContent = on ? 'Stoppen und auswerten' : 'Aufnahme starten';
  $('camFlip').disabled = $('camDelay').disabled = on;
}

function onRecordButton() {
  if (countdown) {
    clearInterval(countdown);
    countdown = null;
    $('camCount').hidden = true;
    setRecordingUi(false);
    status('Selbstauslöser abgebrochen.');
    return;
  }
  if (recorder) return recorder.stop();
  if (!stream) return;
  try {
    audio().resume(); // Ton im Klick freischalten (iOS)
  } catch {}
  let n = +$('camDelay').value;
  if (!n) return startRecording();
  $('camFit').hidden = true;
  $('camCount').hidden = false;
  $('camCount').textContent = n;
  $('camRecBtn').textContent = 'Abbrechen';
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
  try {
    recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8e6 });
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
  beep(1040, 300);
  $('camFit').hidden = true;
  $('camRec').hidden = false;
  setRecordingUi(true);
  const tick = () => {
    const t = Math.floor((performance.now() - recStart) / 1000);
    $('camRec').textContent = `● ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    if (t >= MAX_SECONDS) recorder?.stop();
  };
  tick();
  recTimer = setInterval(tick, 500);
  status('Aufnahme läuft. Halte jede Pose etwa 3 Sekunden.');
}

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
  await handleFile(new File([blob], `Aufnahme-${isoDay(new Date())}.${ext}`, { type, lastModified: Date.now() }));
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
  $('ghostSel').addEventListener('change', updateTemplate);
  $('ghostA').addEventListener('input', updateTemplate);
  cam.addEventListener('loadedmetadata', layoutStage);
  cam.addEventListener('resize', layoutStage);
}
