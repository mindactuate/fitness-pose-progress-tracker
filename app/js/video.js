// Das Video-Element für Scan und Bildauswahl: öffnen, springen, freigeben,
// dazu das Auslesen von Aufnahmedatum und Objektiv aus iPhone-Videos.

import { $ } from './util.js';

export const video = $('vid');

let videoUrl = null;
let seekMisses = 0;
export const slowSeeking = () => seekMisses > 3;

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
}

/**
 * Öffnet eine Videodatei. `onWait(sekunden)` meldet, wie lange das schon dauert.
 * Ergebnis: {ok: true} oder {ok: false, message}.
 */
export async function openVideo(file, onWait) {
  const open = (blob) =>
    new Promise((resolve) => {
      releaseVideo();
      videoUrl = URL.createObjectURL(blob);
      const t0 = performance.now();
      const finish = (v) => {
        clearInterval(timer);
        video.onloadedmetadata = video.onerror = null;
        resolve(v);
      };
      const timer = setInterval(() => {
        const s = Math.round((performance.now() - t0) / 1000);
        onWait?.(s);
        if (s >= 180) finish('timeout');
      }, 1000);
      video.onloadedmetadata = () => finish('ok');
      video.onerror = () => finish('err');
      video.src = videoUrl;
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
    if (['trak', 'mdia', 'minf', 'udta', 'moov'].includes(type)) walkBoxes(dv, o + 8, o + size, out);
    else if (type == 'meta') {
      // QuickTime-„meta“ beginnt direkt mit „hdlr“, ISO-„meta“ hat davor 4 Byte Version/Flags
      const quickTime = fourCC(dv, o + 12) == 'hdlr';
      walkMeta(dv, quickTime ? o + 8 : o + 12, o + size, out, {});
    }
    o += size;
  }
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
