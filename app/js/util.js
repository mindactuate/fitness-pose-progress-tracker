// Kleine Hilfsfunktionen ohne App-Zustand.

export const $ = (id) => document.getElementById(id);

/** Statuszeile oben unter der Navigation. */
export function status(text, isError = false) {
  const el = $('st');
  el.textContent = text;
  el.className = isError ? 'err' : '';
}

/** Mittelpunkt zweier Punkte [x, y]. */
export const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Text für die Ausgabe in HTML entschärfen. */
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Datum im Format JJJJ-MM-TT (lokale Zeit). */
export function isoDay(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

/** „17. Dez. 2026“ aus „2026-12-17“. */
export const fmtDate = (day) =>
  day
    ? new Date(day + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'ohne Datum';

/** „3,25 s“ */
export const fmtSeconds = (t) => t.toFixed(2).replace('.', ',') + ' s';

/** Zahl mit fester Anzahl Nachkommastellen, deutsch formatiert. */
export const fmtNum = (v, digits) =>
  v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** „1 Bild“ / „3 Bilder“ */
export const plural = (n, one, many) => `${n} ${n == 1 ? one : many}`;

export function uid() {
  try {
    return crypto.randomUUID();
  } catch {
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Canvas und Bilder

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Breite und Höhe eines Videos, Bildes oder Canvas. */
export function sourceSize(src) {
  return [src.videoWidth || src.naturalWidth || src.width, src.videoHeight || src.naturalHeight || src.height];
}

/**
 * Zeichnet `src` höchstens `maxW` breit in ein Canvas. Mit `target` wird ein
 * vorhandenes Canvas wiederverwendet (spart Speicher in Schleifen).
 */
export function drawScaled(src, maxW, target) {
  const [W, H] = sourceSize(src);
  const s = maxW ? Math.min(1, maxW / W) : 1;
  const w = Math.round(W * s), h = Math.round(H * s);
  const c = target || makeCanvas(w, h);
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  c.getContext('2d').drawImage(src, 0, 0, w, h);
  return c;
}

export function dataUrlToBlob(url) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
  if (!m) throw new Error('Kein Data-URL');
  const bin = atob(m[3]);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: m[1] || 'application/octet-stream' });
}

export const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });

/** Canvas als JPEG-Blob (mit Ausweg für Browser, deren toBlob versagt). */
export function canvasToJpeg(canvas, quality = 0.9) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        (b) => resolve(b || dataUrlToBlob(canvas.toDataURL('image/jpeg', quality))),
        'image/jpeg',
        quality,
      );
    } catch {
      resolve(null);
    }
  });
}

// ---------- Dateien sichern

/** Löst einen normalen Download aus. */
export function downloadBlob(name, blob) {
  try {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Bild sichern: auf Handys über das Teilen-Menü (dort gibt es „Bild sichern“),
 * sonst als Download. Gibt false zurück, wenn beides nicht geht.
 */
export async function shareOrDownload(name, blob) {
  const file = new File([blob], name, { type: blob.type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e?.name === 'AbortError') return true; // abgebrochen: kein Fehler
    }
  }
  return downloadBlob(name, blob);
}
