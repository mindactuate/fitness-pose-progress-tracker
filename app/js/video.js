// Das Video-Element für Scan und Bildauswahl: öffnen, springen, freigeben,
// dazu das Auslesen von Aufnahmedatum und Objektiv aus iPhone-Videos.

import { $ } from './util.js';

export const video = $('vid');

let videoUrl = null;
let seekMisses = 0;
export const slowSeeking = () => seekMisses > 3;

/** Für den Knopf „Video laden“: im Moment des Tipps laden und kurz anspielen. */
export function startLoading() {
  unlocked = true;
  video.muted = true;
  video
    .play()
    .then(() => video.pause())
    .catch(() => {});
}

// ---------- Bildrate

/** Bilder pro Sekunde des geöffneten Videos (aus der Datei oder beim Abspielen gemessen) */
let fps = 30;
let fpsKnown = false;
let fpsSource = 'angenommen';
export const frameRate = () => fps;
/** Woher die Bildrate stammt: 'aus der Datei', 'beim Abspielen gemessen' oder 'angenommen' */
export const frameRateSource = () => fpsSource;

const COMMON_RATES = [15, 24, 25, 30, 48, 50, 60, 90, 120, 240];

/** Bildrate setzen; Werte nahe einer üblichen Rate (29,97 → 30) werden gerundet. */
function setFrameRate(r, known = true) {
  if (!(r >= 5 && r <= 480)) return;
  const near = COMMON_RATES.find((c) => Math.abs(c - r) / c < 0.03);
  fps = near || r;
  fpsKnown = known;
  fpsSource = known ? 'aus der Datei' : 'beim Abspielen gemessen';
}

/**
 * Zeitpunkt des Videobildes, das `k` Bilder neben dem Bild bei `t` liegt, und zwar seine Mitte:
 * Wer genau auf den Anfang eines Bildes springt, bekommt je nach Browser das vorherige.
 */
export function frameTime(t, k = 0) {
  const i = Math.floor(t * fps + 1e-3) + k;
  return (Math.max(0, i) + 0.5) / fps;
}

// ---------- Springen

/**
 * Springt im Video zu `t` Sekunden und wartet, bis das Bild da ist.
 * Nach 2,5 s ohne Antwort geht es trotzdem weiter (manche Browser melden sich nicht).
 */
export function seek(t) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish);
    video.currentTime = t;
    setTimeout(() => {
      if (!done) seekMisses++;
      finish();
    }, 2500);
  });
}

/**
 * Das Video bleibt geöffnet, solange man Bilder darin wählt. Danach geben wir es frei:
 * iOS hält sonst Datei und Decoder im Speicher, und bei großen Videos stürzt Safari ab.
 */
export function releaseVideo() {
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (videoUrl) {
    URL.revokeObjectURL(videoUrl);
    videoUrl = null;
  }
}

/** Video in den Scan-Bereich („scan“) oder in die Bildauswahl („fine“) hängen. */
export function placeVideo(where) {
  $(where === 'fine' ? 'vslot' : 'vscan').append(video);
  if (where === 'fine') video.controls = true;
}

/**
 * iOS (und z. B. Brave) laden und spielen ein Video erst, wenn der Nutzer dafür getippt hat.
 * Ein load() im Moment eines Tipps schaltet das Video-Element dauerhaft frei, auch für das
 * spätere automatische Abspielen beim Scan. Deshalb bei jedem Tipp aufrufen, solange das
 * Element leer ist.
 */
let unlocked = false;
export function unlockVideo() {
  if (unlocked || video.getAttribute('src')) return;
  unlocked = true;
  video.muted = true;
  try {
    video.load();
  } catch {}
}

/**
 * Öffnet eine Videodatei. `onWait(sekunden)` meldet, wie lange das schon dauert.
 * `onStalled()` kommt, wenn nach 4 s noch nichts geladen ist: Dann wartet der Browser
 * vermutlich auf einen Tipp (iOS, Brave), und die Seite sollte einen Knopf anbieten, der
 * `startLoading()` aufruft. `meta` sind die schon gelesenen Metadaten.
 * Ergebnis: {ok: true} oder {ok: false, message}.
 */
export async function openVideo(file, { onWait, onStalled, meta = null } = {}) {
  fps = 30;
  fpsKnown = false;
  fpsSource = 'angenommen';
  meta = meta || (await readVideoMeta(file));
  if (meta.fps) setFrameRate(meta.fps);

  const open = (blob) =>
    new Promise((resolve) => {
      releaseVideo();
      videoUrl = URL.createObjectURL(blob);
      const t0 = performance.now();
      const finish = (v) => {
        clearInterval(timer);
        video.classList.remove('loading');
        video.onloadedmetadata = video.onerror = null;
        resolve(v);
      };
      const timer = setInterval(() => {
        const s = Math.round((performance.now() - t0) / 1000);
        onWait?.(s);
        if (s === 4 && video.readyState === 0) onStalled?.();
        if (s >= 180) finish('timeout');
      }, 1000);
      video.onloadedmetadata = () => finish('ok');
      video.onerror = () => finish('err');
      video.classList.add('loading');
      video.muted = true;
      video.src = videoUrl;
      video.load();
      if (video.readyState >= 1) finish('ok');
    });

  let res = await open(file);
  // Manche Dateien (z. B. .mov ohne passenden Typ) öffnen sich erst als „video/mp4“
  if (res === 'err') res = await open(new Blob([file], { type: 'video/mp4' }));
  if (res !== 'ok') {
    const err = video.error;
    return {
      ok: false,
      message:
        res === 'timeout'
          ? 'Nach 3 Minuten keine Antwort.'
          : `Fehler ${err?.code ?? '?'}${err?.message ? ' (' + err.message + ')' : ''}.`,
    };
  }
  try {
    await video.play();
    video.pause();
  } catch {}
  // WebM aus dem MediaRecorder hat oft keine Dauer (Infinity): einmal ans Ende springen
  if (!isFinite(video.duration)) {
    await new Promise((resolve) => {
      const check = () => {
        if (isFinite(video.duration)) {
          video.removeEventListener('durationchange', check);
          resolve();
        }
      };
      video.addEventListener('durationchange', check);
      video.currentTime = 1e101;
      setTimeout(resolve, 8000);
    });
    if (!isFinite(video.duration)) return { ok: false, message: 'Die Länge der Aufnahme ließ sich nicht ermitteln.' };
    await seek(0);
  }
  seekMisses = 0;
  return { ok: true };
}

// ---------- Abtasten durch Abspielen

/**
 * Spielt das Video stumm ab und ruft `onFrame(t)` etwa alle `step` Sekunden auf, synchron in dem
 * Moment, in dem das Videobild zu `t` angezeigt wird (requestVideoFrameCallback). Das ist viel
 * schneller als für jedes Bild einzeln zu springen, vor allem auf iOS.
 * Die Abspielgeschwindigkeit passt sich an, damit die Auswertung mitkommt.
 * Ergebnis: Zeitpunkt, bis zu dem abgetastet wurde (duration = komplett), oder 0, wenn der
 * Browser das nicht kann. Ohne bekannte Bildrate wird sie dabei gemessen.
 */
export async function playThrough(start, step, onFrame) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return 0;
  const duration = video.duration;
  video.muted = true;
  await seek(Math.max(0, start - step));
  let next = start;
  let reached = 0;
  const gaps = [];
  let last = null;
  let cost = 0;
  const done = await new Promise((resolve) => {
    let watchdog = 0;
    let handle = 0;
    let active = true;
    const finish = (ok) => {
      if (!active) return;
      active = false;
      clearTimeout(watchdog);
      video.cancelVideoFrameCallback?.(handle); // kein verwaister Rückruf beim nächsten Abspielen
      video.onended = null;
      video.pause();
      resolve(ok);
    };
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => finish(false), 4000); // hängt die Wiedergabe, abbrechen
    };
    const onVideoFrame = (_, meta) => {
      if (!active) return;
      arm();
      const t = meta.mediaTime;
      if (last != null && t > last) gaps.push(t - last);
      last = t;
      if (t >= next - 0.002) {
        const a = performance.now();
        onFrame(t);
        cost = cost ? cost * 0.7 + (performance.now() - a) * 0.3 : performance.now() - a;
        reached = t;
        while (next <= t + 0.002) next += step;
        // Während einer Auswertung läuft das Video weiter. So schnell abspielen, dass bis zur
        // nächsten Probe gerade eine Auswertung passt (jede Probe trägt ohnehin den echten
        // Zeitpunkt ihres Bildes)
        video.playbackRate = Math.max(0.5, Math.min(4, (0.9 * step) / Math.max(0.001, cost / 1000)));
      }
      if (next >= duration || video.ended) return finish(true);
      handle = video.requestVideoFrameCallback(onVideoFrame);
    };
    video.onended = () => finish(true);
    video.playbackRate = 2;
    handle = video.requestVideoFrameCallback(onVideoFrame);
    arm();
    video.play().catch(() => finish(false));
  });
  video.playbackRate = 1;
  // Bildrate schätzen: der kleinste häufige Abstand zweier angezeigter Bilder
  if (!fpsKnown && gaps.length > 10) {
    gaps.sort((a, b) => a - b);
    setFrameRate(1 / gaps[Math.floor(gaps.length * 0.1)], false);
  }
  return done ? duration : reached;
}

// ---------- QuickTime-Metadaten (iPhone: Aufnahmedatum, Objektiv)

const fourCC = (dv, o) =>
  String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

/**
 * Liest die Metadaten-Schlüssel aus dem „moov“-Block einer MP4/MOV-Datei, z. B.
 * com.apple.quicktime.creationdate und com.apple.quicktime.camera.lens_model.
 */
export async function readVideoMeta(file) {
  const out = {};
  const read = (a, b) => file.slice(a, b).arrayBuffer();
  let pos = 0;
  try {
    while (pos + 8 <= file.size) {
      const h = new DataView(await read(pos, pos + 16));
      let size = h.getUint32(0);
      const type = fourCC(h, 4);
      if (size == 1) size = Number(h.getBigUint64(8));
      else if (size == 0) size = file.size - pos;
      if (size < 8) break;
      if (type == 'moov') {
        walkBoxes(new DataView(await read(pos, pos + size)), 8, size, out);
        break;
      }
      pos += size;
    }
  } catch {}
  return out;
}

function walkBoxes(dv, start, end, out) {
  let o = start;
  while (o + 8 <= end) {
    const size = dv.getUint32(o), type = fourCC(dv, o + 4);
    if (size < 8 || o + size > end) break;
    if (type == 'trak') {
      const rate = trackFrameRate(dv, o + 8, o + size);
      if (rate && !out.fps) out.fps = rate;
      walkBoxes(dv, o + 8, o + size, out);
    } else if (['mdia', 'minf', 'udta', 'moov'].includes(type)) walkBoxes(dv, o + 8, o + size, out);
    else if (type == 'meta') {
      // QuickTime-„meta“ beginnt direkt mit „hdlr“, ISO-„meta“ hat davor 4 Byte Version/Flags
      const quickTime = fourCC(dv, o + 12) == 'hdlr';
      walkMeta(dv, quickTime ? o + 8 : o + 12, o + size, out, {});
    }
    o += size;
  }
}

/** Bildrate einer Videospur: Anzahl Bilder / Dauer laut „stts“-Tabelle; sonst 0. */
function trackFrameRate(dv, start, end) {
  let timescale = 0, handler = '', frames = 0, ticks = 0;
  const walk = (s, e) => {
    let o = s;
    while (o + 8 <= e) {
      const size = dv.getUint32(o), type = fourCC(dv, o + 4);
      if (size < 8 || o + size > e) break;
      if (type == 'mdia' || type == 'minf' || type == 'stbl') walk(o + 8, o + size);
      else if (type == 'mdhd') timescale = dv.getUint32(o + (dv.getUint8(o + 8) == 1 ? 28 : 20));
      else if (type == 'hdlr') handler = fourCC(dv, o + 16);
      else if (type == 'stts') {
        const n = dv.getUint32(o + 12);
        for (let i = 0; i < n && o + 24 + 8 * i <= o + size; i++) {
          const count = dv.getUint32(o + 16 + 8 * i), delta = dv.getUint32(o + 20 + 8 * i);
          frames += count;
          ticks += count * delta;
        }
      }
      o += size;
    }
  };
  walk(start, end);
  return handler == 'vide' && timescale && ticks ? (frames * timescale) / ticks : 0;
}

function walkMeta(dv, start, end, out, keys) {
  const td = new TextDecoder();
  let o = start;
  while (o + 8 <= end) {
    const size = dv.getUint32(o), type = fourCC(dv, o + 4);
    if (size < 8 || o + size > end) break;
    if (type == 'keys') {
      const n = dv.getUint32(o + 12);
      let p = o + 16;
      for (let i = 1; i <= n; i++) {
        const ks = dv.getUint32(p);
        keys[i] = td.decode(new Uint8Array(dv.buffer, dv.byteOffset + p + 8, ks - 8));
        p += ks;
      }
    }
    if (type == 'ilst') {
      let p = o + 8;
      while (p + 8 < o + size) {
        const itemSize = dv.getUint32(p), idx = dv.getUint32(p + 4);
        let q = p + 8;
        while (q + 16 <= p + itemSize) {
          const ds = dv.getUint32(q);
          if (fourCC(dv, q + 4) == 'data') {
            const dataType = dv.getUint32(q + 8) & 0xffffff;
            if (dataType == 1) out[keys[idx] || idx] = td.decode(new Uint8Array(dv.buffer, dv.byteOffset + q + 16, ds - 16));
          }
          q += ds || itemSize;
        }
        p += itemSize;
      }
    }
    o += size;
  }
}
