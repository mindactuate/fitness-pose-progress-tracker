// Video oder Foto auswerten und Vorschläge je Pose erzeugen.
//
// Ablauf beim Video:
//  1. Abtasten: alle 0,25–0,4 s ein Bild, Körperpunkte erkennen, Fingerabdruck und Schärfe merken
//  2. Gehaltene Abschnitte finden (Fingerabdruck ändert sich kaum, mindestens 4 Bilder ≈ 1 s)
//  3. Vorschläge je Pose: mit gespeicherten Beispielen die ähnlichsten, ruhigsten Bilder;
//     ohne Beispiele grobe Regeln auf den gehaltenen Abschnitten
//  4. Bilder in voller Auflösung holen (jeweils das schärfste der benachbarten Videobilder)

import { $, status, isoDay, drawScaled, makeCanvas, prefersReducedMotion } from './util.js';
import { detectNow, descriptor, distance, distanceToExamples, ruleGuess, sharpness, isReady } from './detect.js';
import {
  video, seek, openVideo, releaseVideo, readVideoMeta, placeVideo, slowSeeking, playThrough, startLoading, frameRate, frameRateSource,
} from './video.js';
import { stats } from './stats.js';
import { state, examplesOf } from './store.js';
import { session, resetSession, pickOf } from './session.js';
import { candidateFrom, captureFrame } from './frames.js';
import { showReview } from './review.js';

/** Schwellen der Auswertung (Abstände in Rumpflängen, siehe detect.js) */
const STILL = 0.08; // Bild-zu-Bild-Abstand, ab dem eine Pose als „gehalten“ gilt
const MIN_HELD_SAMPLES = 4; // ≈ 1 s
const MERGE_DIST = 0.12; // benachbarte Abschnitte mit ähnlicher Pose zusammenlegen …
const MERGE_GAP = 1.6; // … wenn höchstens so viele Sekunden dazwischen liegen
const MATCH = 0.6; // höchstens so weit von einem Beispiel entfernt, um als Treffer zu gelten
const SURE = 0.4; // darunter wird ein Treffer vorausgewählt
const EXTRA_DIST = 0.45; // gehaltene Pose, die weiter als das von allen Posen weg ist → „weitere Pose“
const MAX_SUGGESTIONS = 3;
const SAMPLE_W = 480;

/** Video oder Foto verarbeiten. `recorded`: gerade in der App aufgenommen (kann gespeichert werden). */
export async function handleFile(file, { recorded = false, tilt = null } = {}) {
  if (session.scanning) return;
  $('res').hidden = true;
  $('fine').hidden = true;
  resetSession();
  session.recorded = recorded ? file : null;
  session.tilt = recorded ? tilt : null;
  $('recSave').hidden = !recorded;
  try {
    if (/^video\//.test(file.type) || /\.(mov|mp4|m4v)$/i.test(file.name)) await scanVideo(file);
    else await addPhoto(file);
  } catch (err) {
    status('Fehler beim Lesen: ' + (err?.message || err), true);
    session.scanning = false;
  }
}

// ---------- Foto

async function addPhoto(file) {
  releaseVideo();
  const im = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((resolve, reject) => {
      im.onload = resolve;
      im.onerror = reject;
      im.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
  $('date').value = isoDay(new Date(file.lastModified));
  session.lens = '';
  const c = await candidateFrom(im);
  session.source = { duration: 0, file, image: true };
  for (const p of state.poses) pickOf(p);

  // Der ähnlichsten Pose zuordnen; ohne Beispiele nach groben Regeln
  let best = null;
  if (c.d) {
    for (const p of state.poses) {
      const ex = examplesOf(p);
      const d = ex.length ? distanceToExamples(c.d, ex) : Infinity;
      if (d < (best?.d ?? Infinity)) best = { p, d };
    }
  }
  if (!best && c.lm) {
    const guess = ruleGuess(c.lm);
    if (state.poses.includes(guess)) best = { p: guess, d: 0.3, rule: true };
  }
  if (best && best.d < MATCH) {
    c.score = best.d;
    c.rule = !!best.rule;
    const P = pickOf(best.p);
    P.cands.push(c);
    P.sel = 0;
  } else {
    session.extras.push({ c });
  }
  showReview();
  status('Foto geladen.');
}

// ---------- Video

function showProgress(fraction, text) {
  if (fraction != null) $('bar').style.width = fraction * 100 + '%';
  if (text != null) $('scanTx').textContent = text;
}

// Die Auswertung hat drei Schritte; oben steht immer, welcher gerade läuft.
const STEPS = ['Video öffnen', 'Posen suchen', 'Beste Bilder holen'];
const showStep = (i) => status(`Schritt ${i} von 3: ${STEPS[i - 1]} …`);

async function scanVideo(file) {
  const tStart = performance.now();
  session.scanning = true;
  $('scan').hidden = false;
  $('scanUnblock').hidden = true;
  showProgress(0, '');
  showStep(1);

  // Aufnahmedatum und Objektiv aus den Metadaten (iPhone), sonst Dateidatum
  const meta = await readVideoMeta(file);
  const created = meta['com.apple.quicktime.creationdate'];
  session.lens = meta['com.apple.quicktime.camera.lens_model'] || '';
  const d = created ? new Date(created.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) : new Date(file.lastModified);
  $('date').value = isNaN(d) ? isoDay(new Date(file.lastModified)) : isoDay(d);
  $('meta').textContent = `${file.name} · ${(file.size / 1e6).toFixed(0)} MB · Aufnahme ${
    isNaN(d) ? 'unbekannt' : d.toLocaleString('de-DE')
  }${session.lens ? ' · ' + session.lens : ''}`;

  placeVideo('scan');
  video.controls = false; // während der Auswertung nichts zum Antippen anbieten
  const big = file.size > 100e6;
  const opened = await openVideo(file, {
    meta,
    onWait: (s) =>
      $('scanUnblock').hidden &&
      showProgress(null, `Video wird geladen … ${s} s` + (big && s > 2 ? ' (große Videos brauchen etwas)' : '')),
    onStalled: () => {
      $('scanUnblock').hidden = false;
      showProgress(null, 'Dein Browser lädt das Video erst nach einem Tipp.');
      status('Tippe auf „Video laden“, um die Auswertung zu starten.');
    },
  });
  $('scanUnblock').hidden = true;
  if (!opened.ok) {
    video.controls = true;
    status('Das Video ließ sich im Browser nicht öffnen.', true);
    showProgress(null, opened.message);
    session.scanning = false;
    return;
  }
  const duration = video.duration;
  session.source = { duration, file };
  $('fineR').max = duration;

  if (!isReady()) {
    status('Ohne Posenerkennung: suche die Bilder mit „Im Video suchen“.', true);
    video.controls = true;
    for (const p of state.poses) pickOf(p);
    session.scanning = false;
    showReview();
    return;
  }

  showStep(2);
  const tSample = performance.now();
  const samples = await sampleVideo(duration);
  const sampleSec = (performance.now() - tSample) / 1000;
  const held = findHeldPoses(samples);
  const plan = suggestionsPerPose(samples, held);
  const extras = unmatchedHeldPoses(held, plan);
  showStep(3);
  await captureSuggestions(plan, extras, duration);

  const found = [...session.picks.values()].filter((x) => x.cands.length).length;
  stats.scan = {
    sizeMB: file.size / 1e6,
    duration,
    width: video.videoWidth,
    height: video.videoHeight,
    fps: frameRate(),
    fpsSource: frameRateSource(),
    samples: samples.length,
    withPerson: samples.filter((s) => s.lm).length,
    step: samples.step,
    playedTo: samples.playedTo,
    sampleSec,
    totalSec: (performance.now() - tStart) / 1000,
    held: held.length,
    posesFound: found,
    extras: session.extras.length,
  };
  showProgress(1, `${held.length} gehaltene Posen erkannt · Vorschläge für ${found} gespeicherte Pose${
    found == 1 ? '' : 'n'
  } · ${session.extras.length} weitere`);
  status('Fertig. Prüfe die Vorschläge.');
  video.controls = true;
  session.scanning = false;
  showReview();
  $('res').scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

/**
 * 1. Video abtasten (80 % des Fortschrittsbalkens). Am schnellsten durch Abspielen; kann der
 * Browser das nicht oder hängt die Wiedergabe, geht es Bild für Bild mit Springen weiter.
 */
async function sampleVideo(duration) {
  const samples = [];
  const step = duration > 90 ? 0.4 : duration > 45 ? 0.3 : 0.25;
  const t0 = performance.now();
  const canvas = makeCanvas(1, 1);
  let lastShown = 0;

  const take = (t) => {
    const c = drawScaled(video, SAMPLE_W, canvas);
    let lm = null;
    try {
      lm = detectNow(c);
    } catch {}
    samples.push({ t, lm, d: lm ? descriptor(lm) : null, sharp: sharpness(c) });

    const now = performance.now();
    if (now - lastShown < 200 && t < duration - step) return; // Anzeige nicht bei jedem Bild
    lastShown = now;
    const p = Math.min(1, t / duration);
    const elapsed = (now - t0) / 1000;
    const rest = p > 0.05 ? Math.round(elapsed / p - elapsed) : null;
    showProgress(
      p * 0.8,
      `Posen suchen … ${Math.round(p * 100)} %` +
        (rest != null ? ` · noch etwa ${rest < 60 ? rest + ' s' : Math.round(rest / 60) + ' min'}` : '') +
        (slowSeeking() ? ' · das Springen im Video ist hier langsam' : ''),
    );
  };

  const start = 0.05;
  const reached = await playThrough(start, step, take);
  samples.step = step;
  samples.playedTo = reached || 0; // bis hier per Abspielen, danach per Springen
  for (let t = reached ? reached + step : start; t < duration; t += step) {
    await seek(t);
    take(t);
  }
  // Bewegung je Bild: Abstand zum ähnlicheren Nachbarn (1 = unbekannt)
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const m = [samples[i - 1], samples[i + 1]].filter((x) => x?.d && s.d).map((x) => distance(x.d, s.d));
    s.motion = m.length ? Math.min(...m) : 1;
  }
  // Geglätteter Fingerabdruck: Mittel mit ruhigen Nachbarn. Die Erkennung schwankt von Bild zu
  // Bild leicht; so hängt die Bewertung weniger davon ab, welche Bilder genau getroffen wurden.
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!s.d) continue;
    const near = [samples[i - 1], s, samples[i + 1]].filter((x) => x?.d && distance(x.d, s.d) < STILL);
    s.ds = meanDescriptor(near);
  }
  return samples;
}

/** Gleichstand bei Abständen: Unterschiede unter dieser Schwelle zählen nicht */
const TIE = 0.03;
const bucket = (x) => Math.round(x / TIE);

const meanDescriptor = (list) => list[0].d.map((_, k) => list.reduce((x, s) => x + s.d[k], 0) / list.length);

/** 2. Gehaltene Abschnitte: [{samples, mean, best}] */
function findHeldPoses(samples) {
  const runs = [];
  let cur = null;
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i], prev = samples[i - 1];
    if (s.d && prev.d && distance(s.d, prev.d) < STILL) {
      if (!cur) {
        cur = [prev];
        runs.push(cur);
      }
      cur.push(s);
    } else cur = null;
  }
  // Kurz unterbrochene Abschnitte derselben Pose zusammenlegen
  const held = [];
  for (const run of runs.filter((r) => r.length >= MIN_HELD_SAMPLES)) {
    const last = held.at(-1);
    if (last && distance(last.mean, meanDescriptor(run)) < MERGE_DIST && run[0].t - last.samples.at(-1).t < MERGE_GAP) {
      last.samples.push(...run);
      last.mean = meanDescriptor(last.samples);
    } else held.push({ samples: run, mean: meanDescriptor(run) });
  }
  // Bestes Bild je Abschnitt: aus dem Kern (ohne Ein- und Ausschwingen) die typischere
  // Hälfte, davon ein scharfes. Unter fast gleich scharfen das mittlere, damit die Wahl nicht
  // an Zufällen hängt (das schärfste Nachbarbild sucht captureFrame danach ohnehin noch)
  for (const h of held) {
    const a = h.samples;
    const cut = Math.max(1, Math.floor(a.length * 0.2));
    const core = a.length > 4 ? a.slice(cut, -cut) : a;
    const typical = core
      .slice()
      .sort((x, y) => distance(x.d, h.mean) - distance(y.d, h.mean))
      .slice(0, Math.max(1, Math.ceil(core.length / 2)));
    const sharpest = Math.max(...typical.map((x) => x.sharp));
    const center = (a[0].t + a.at(-1).t) / 2;
    h.best = typical
      .filter((x) => x.sharp >= sharpest * 0.9)
      .sort((x, y) => Math.abs(x.t - center) - Math.abs(y.t - center))[0];
  }
  return held;
}

/**
 * 3. Bis zu drei Vorschläge je Pose: [{pose, list: [{s, pd, rule}]}]
 * Zuerst gehaltene Abschnitte, bewertet über ihren mittleren Fingerabdruck (stabil, weil über
 * viele Bilder gemittelt). Fehlen Abschnitte, kommen einzelne ruhige Bilder dazu.
 * Bei Gleichstand gewinnt der längere, dann der frühere Abschnitt.
 */
function suggestionsPerPose(samples, held) {
  const withPose = samples.filter((s) => s.ds);
  const farApart = (list, t) => list.every((y) => Math.abs(y.s.t - t) > 1.2);
  return state.poses.map((pose) => {
    const ex = examplesOf(pose);
    const list = [];
    if (ex.length) {
      const sections = held
        .map((h) => ({ s: h.best, pd: distanceToExamples(h.mean, ex), n: h.samples.length }))
        .filter((x) => x.pd < MATCH)
        .sort((a, b) => bucket(a.pd) - bucket(b.pd) || b.n - a.n || a.s.t - b.s.t);
      for (const x of sections) if (list.length < MAX_SUGGESTIONS && farApart(list, x.s.t)) list.push(x);

      // Ähnlichkeit zu den Beispielen, ruhige Bilder bevorzugt; Vorschläge mindestens 1,2 s auseinander
      const scored = [];
      for (const s of withPose) {
        const pd = distanceToExamples(s.ds, ex);
        if (pd < MATCH) scored.push({ s, pd, score: pd + 0.6 * s.motion });
      }
      scored.sort((a, b) => bucket(a.score) - bucket(b.score) || a.s.t - b.s.t);
      for (const x of scored) if (list.length < MAX_SUGGESTIONS && farApart(list, x.s.t)) list.push(x);
      list.sort((a, b) => bucket(a.pd) - bucket(b.pd) || (b.n || 0) - (a.n || 0) || a.s.t - b.s.t);
    } else {
      // Ohne Beispiele: grobe Regeln; Abschnitte ähnlicher Länge gelten als gleich lang
      list.push(
        ...held
          .filter((h) => h.best.lm && ruleGuess(h.best.lm) === pose)
          .sort((a, b) => Math.round(b.samples.length / 3) - Math.round(a.samples.length / 3) || a.best.t - b.best.t)
          .slice(0, MAX_SUGGESTIONS)
          .map((h) => ({ s: h.best, pd: 0.3, rule: true })),
      );
    }
    return { pose, list };
  });
}

/** Gehaltene Posen, die zu keiner gespeicherten passen und nicht schon vorgeschlagen sind. */
function unmatchedHeldPoses(held, plan) {
  const withExamples = state.poses.filter((p) => examplesOf(p).length);
  const used = plan.flatMap((x) => x.list.map((y) => y.s.t));
  return held.filter((h) => {
    const nearest = withExamples.length ? Math.min(...withExamples.map((p) => distanceToExamples(h.mean, examplesOf(p)))) : 1;
    return nearest > EXTRA_DIST && used.every((t) => Math.abs(t - h.best.t) > 1.0);
  });
}

/** 4. Bilder in voller Auflösung holen und Vorauswahl treffen (restliche 20 % des Balkens). */
async function captureSuggestions(plan, extras, duration) {
  const total = plan.reduce((n, x) => n + x.list.length, 0) + extras.length;
  let done = 0;
  const cache = new Map(); // gleiche Stelle nicht zweimal holen
  const capture = async (t) => {
    const key = Math.round(t * 4);
    if (!cache.has(key)) cache.set(key, await captureFrame(t, duration, true));
    done++;
    showProgress(0.8 + (0.2 * done) / Math.max(1, total), `Beste Bilder holen … ${done} von ${total}`);
    return cache.get(key);
  };

  for (const { pose, list } of plan) {
    const cands = [];
    for (const x of list) cands.push({ ...(await capture(x.s.t)), score: x.pd, rule: !!x.rule });
    const sure = cands.length && (cands[0].rule || cands[0].score < SURE);
    session.picks.set(pose, { cands, sel: sure ? 0 : -1 });
  }

  // Dasselbe Videobild nicht für zwei Posen vorauswählen: die ähnlichste Pose bekommt es
  const taken = [];
  const withCands = [...session.picks.values()].filter((P) => P.cands.length).sort((a, b) => a.cands[0].score - b.cands[0].score);
  for (const P of withCands) {
    P.sel = P.cands.findIndex((c) => (c.rule || c.score < SURE) && taken.every((t) => Math.abs(t - c.t) > 0.5));
    if (P.sel >= 0) taken.push(P.cands[P.sel].t);
  }

  for (const h of extras) session.extras.push({ c: await capture(h.best.t) });
}
