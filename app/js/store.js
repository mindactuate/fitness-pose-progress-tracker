// Speicher: Posenliste und Bild-Einträge in IndexedDB, dazu Bild-URLs, Vorschaubilder
// und Sicherung. Fällt IndexedDB aus (z. B. privater Modus), bleibt alles im Arbeitsspeicher.
//
// Eintrag (entries):
//   id, pose, date (JJJJ-MM-TT), created (ms), src (Dateiname), t (Sekunde im Video), lens
//   img   {buf: ArrayBuffer, type}   JPEG, höchstens 1440 px breit
//   thumb {buf: ArrayBuffer, type}   JPEG-Vorschau, 240 px breit (fehlt bei alten Einträgen)
//   W, H  Bildgröße
//   pts   Punkte in Pixeln {ls, rs, lh, rh, nose, navel, nl, nr, m1, m2}: [x, y];
//         nose = Halsgrube bzw. Nacken (Name aus alten Zeiten), nl/nr = Brustwarzen (von vorne),
//         m1/m2 = Merkpunkte am Rücken (von dir gesetzt); kn (Kniemitte) aus Stand 2 wird nicht mehr benutzt
//   ptsV  Stand der Punkte (siehe upgrade.js)
//   pv    Sichtbarkeit bzw. Fundsicherheit dieser Punkte {nose, nl, …}: 0–1 (fehlt bei alten Einträgen)
//   moved Punkte, die du im Editor selbst gesetzt hast {lh: true, …}
//   frameT Rumpflänge vor dem ersten Verschieben (hält den Ausschnitt fest)
//   view  'front' | 'back' (Gesicht sichtbar oder nicht; fehlt bei alten Einträgen)
//   desc  Pose-Fingerabdruck (siehe detect.js) oder null
//   adj   Feinkorrektur {s, dx, dy, r}
//   cam   Lage des Handys bei einer Aufnahme in der App {pitch, roll} in Grad (siehe level.js; fehlt sonst)
// Bilder liegen als ArrayBuffer statt Blob vor, weil ältere iOS-Versionen Blobs in
// IndexedDB nicht zuverlässig speichern.

import { emit } from './events.js';
import { canvasToJpeg, dataUrlToBlob, drawScaled } from './util.js';
import { zipBlob, readZip, isZip } from './zip.js';

// Interner Name aus der Zeit, als die App „Körper-Verlauf“ hieß. Nicht ändern, sonst
// findet die App die gespeicherten Bilder nicht mehr.
const DB_NAME = 'koerper-verlauf';
/** Kennung in Sicherungen; ältere Sicherungen tragen noch 'koerper-verlauf' */
const BACKUP_APP = 'pose-progress';
const BACKUP_APPS = [BACKUP_APP, 'koerper-verlauf'];
const DEFAULT_POSES = ['Vorne locker', 'Vorne angespannt', 'Seite', 'Rücken'];
export const THUMB_W = 240;
const EXAMPLES_PER_POSE = 12;

export const state = {
  poses: [...DEFAULT_POSES],
  /** alle Einträge, nach Datum sortiert */
  entries: [],
};
let byPose = new Map();
let examplesByPose = new Map();

let db = null;
let storeError = '';
const mem = { entries: new Map(), meta: new Map() };

export const isPersistent = () => !!db;
export const lastStoreError = () => storeError;

// ---------- IndexedDB

function openDb() {
  return new Promise((resolve) => {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('entries', { keyPath: 'id' });
        r.result.createObjectStore('meta');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

const store = (name, mode) => db.transaction(name, mode).objectStore(name);
const request = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export async function putEntry(e) {
  mem.entries.set(e.id, e);
  if (!db) return;
  try {
    await new Promise((resolve, reject) => {
      const t = db.transaction('entries', 'readwrite');
      t.objectStore('entries').put(e);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('abgebrochen'));
    });
  } catch (err) {
    db = null;
    storeError = String(err?.name || err?.message || err);
    throw err;
  }
}

export async function deleteEntry(id) {
  mem.entries.delete(id);
  forget(id);
  if (db) await request(store('entries', 'readwrite').delete(id));
}

async function allEntries() {
  if (db) {
    try {
      for (const e of await request(store('entries').getAll())) mem.entries.set(e.id, e);
    } catch {
      db = null;
    }
  }
  return [...mem.entries.values()];
}

async function setMeta(key, value) {
  mem.meta.set(key, value);
  if (db) {
    try {
      await request(store('meta', 'readwrite').put(value, key));
    } catch {}
  }
}

async function getMeta(key) {
  if (!db) return mem.meta.get(key);
  return request(store('meta').get(key));
}

/** Datenbank öffnen und Posenliste laden. */
export async function openStore() {
  db = await openDb();
  try {
    navigator.storage?.persist?.();
  } catch {}
  const poses = await getMeta('poses').catch(() => null);
  if (Array.isArray(poses) && poses.length) state.poses = poses;
  const choices = await getMeta('pointChoices').catch(() => null);
  if (choices && typeof choices === 'object') pointChoices = choices;
}

/** Einträge neu laden, Indizes aufbauen und alle Ansichten benachrichtigen. */
export async function reload() {
  state.entries = (await allEntries()).sort(
    (a, b) => (a.date || '').localeCompare(b.date || '') || a.created - b.created,
  );
  byPose = new Map();
  for (const e of state.entries) {
    if (!byPose.has(e.pose)) byPose.set(e.pose, []);
    byPose.get(e.pose).push(e);
  }
  examplesByPose = new Map();
  emit('data-changed');
}

/** Alle Einträge einer Pose, nach Datum sortiert. */
export const entriesOf = (pose) => byPose.get(pose) || [];
export const lastEntryOf = (pose) => entriesOf(pose).at(-1);

/** Die letzten Einträge einer Pose mit Fingerabdruck (Beispiele für die Zuordnung). */
export function examplesOf(pose) {
  if (!examplesByPose.has(pose)) {
    examplesByPose.set(pose, entriesOf(pose).filter((e) => e.desc).slice(-EXAMPLES_PER_POSE));
  }
  return examplesByPose.get(pose);
}

// ---------- Posen

export const savePoses = () => setMeta('poses', state.poses);

/** Auswahl „Ausrichten nach“ je Pose: {Pose: {Gruppe: an/aus}} */
let pointChoices = {};
export const pointChoiceOf = (pose) => pointChoices[pose] || {};
export async function setPointChoice(pose, choice) {
  if (!pose) return;
  pointChoices = { ...pointChoices, [pose]: { ...choice } };
  await setMeta('pointChoices', pointChoices);
}

/** Legt eine Pose an, falls es sie noch nicht gibt. Gibt true zurück, wenn neu. */
export async function addPose(name) {
  if (!name || state.poses.includes(name)) return false;
  state.poses.push(name);
  await savePoses();
  return true;
}

export async function renamePose(from, to) {
  const i = state.poses.indexOf(from);
  if (i < 0 || !to || state.poses.includes(to)) return false;
  state.poses[i] = to;
  if (pointChoices[from]) {
    const { [from]: c, ...rest } = pointChoices;
    pointChoices = { ...rest, [to]: c };
    await setMeta('pointChoices', pointChoices);
  }
  for (const e of entriesOf(from)) {
    e.pose = to;
    await putEntry(e);
  }
  await savePoses();
  emit('pose:renamed', { from, to });
  await reload();
  return true;
}

export async function deletePose(name) {
  for (const e of entriesOf(name)) await deleteEntry(e.id).catch(() => {});
  state.poses = state.poses.filter((p) => p !== name);
  await savePoses();
  if (pointChoices[name]) {
    const { [name]: _, ...rest } = pointChoices;
    pointChoices = rest;
    await setMeta('pointChoices', pointChoices);
  }
  emit('pose:deleted', { pose: name });
  await reload();
}

// ---------- Bilder

const asBlob = (x) => (x instanceof Blob ? x : new Blob([x.buf], { type: x.type || 'image/jpeg' }));
export const imageBlob = (e) => asBlob(e.img);
export const imageBytes = (e) => (e.img ? e.img.size ?? e.img.buf?.byteLength ?? 0 : 0);
export const blobToStored = async (blob) => ({ buf: await blob.arrayBuffer(), type: blob.type || 'image/jpeg' });

const urls = new Map();
function cachedUrl(key, make) {
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(make()));
  return urls.get(key);
}

/** Objekt-URL des Bildes in voller Größe. */
export const imageUrl = (e) => cachedUrl(e.id, () => imageBlob(e));

/** Objekt-URL des Vorschaubildes; ohne Vorschau das große Bild (wird im Hintergrund nachgeholt). */
export function thumbUrl(e) {
  if (!e.thumb) {
    queueThumb(e);
    return imageUrl(e);
  }
  return cachedUrl('t:' + e.id, () => asBlob(e.thumb));
}

// Dekodierte Bilder für das Zeichnen. Begrenzt, weil jedes große Bild mehrere MB
// Arbeitsspeicher belegt (auf dem iPhone sonst Absturzgefahr).
const IMAGE_CACHE_MAX = 12;
const images = new Map();

/** Lädt das große Bild eines Eintrags (Promise<HTMLImageElement|null>). */
export function loadImage(e) {
  if (images.has(e.id)) {
    const p = images.get(e.id);
    images.delete(e.id);
    images.set(e.id, p); // als zuletzt benutzt markieren
    return p;
  }
  const p = new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = imageUrl(e);
  });
  images.set(e.id, p);
  while (images.size > IMAGE_CACHE_MAX) images.delete(images.keys().next().value);
  return p;
}

/** Speicher eines Eintrags freigeben (Objekt-URLs und dekodiertes Bild). */
export function forget(id) {
  for (const key of [id, 't:' + id]) {
    const u = urls.get(key);
    if (u) URL.revokeObjectURL(u);
    urls.delete(key);
  }
  images.delete(id);
}

// Vorschaubilder für alte Einträge nachträglich erzeugen, eins nach dem anderen.
const thumbQueue = new Set();
let thumbRunning = false;
function queueThumb(e) {
  thumbQueue.add(e);
  if (!thumbRunning) setTimeout(processThumbs, 300);
}
async function processThumbs() {
  thumbRunning = true;
  for (const e of thumbQueue) {
    thumbQueue.delete(e);
    if (e.thumb || !mem.entries.has(e.id)) continue;
    const im = await loadImage(e);
    if (!im) continue;
    const blob = await canvasToJpeg(drawScaled(im, THUMB_W), 0.8);
    if (!blob) continue;
    e.thumb = await blobToStored(blob);
    await putEntry(e).catch(() => {});
  }
  thumbRunning = false;
}

// ---------- Sicherung
//
// ZIP-Datei mit sicherung.json (Posen und Einträge ohne Bilddaten) und den Bildern unter
// bilder/<id>.jpg. Ältere Sicherungen (eine JSON-Datei mit Bildern als Data-URL) lassen sich
// weiterhin laden.

const BACKUP_JSON = 'sicherung.json';
const imagePath = (e) => `bilder/${e.id}.${/png/.test(e.img?.type) ? 'png' : 'jpg'}`;

export async function backupBlob() {
  const entries = [];
  const files = [];
  for (const e of state.entries) {
    const { thumb, img, ...rest } = e; // Vorschaubilder werden beim Laden neu erzeugt
    const path = imagePath(e);
    entries.push({ ...rest, img: path });
    files.push({ name: path, data: img instanceof Blob ? img : img.buf });
  }
  const data = { app: BACKUP_APP, version: 2, poses: state.poses, pointChoices, entries };
  return zipBlob([{ name: BACKUP_JSON, data: JSON.stringify(data, null, 1) }, ...files]);
}

/** Sicherung (ZIP oder ältere JSON-Datei) einlesen. Gibt die Anzahl geladener Bilder zurück; wirft bei ungültiger Datei. */
export async function restoreBackup(file) {
  let data, imageOf;
  if (await isZip(file)) {
    const zip = await readZip(file);
    const json = zip.get(BACKUP_JSON);
    if (!json) throw new Error('keine Sicherung');
    data = JSON.parse(await (await json.read()).text());
    imageOf = async (x) => {
      const f = zip.get(x.img);
      if (!f) throw new Error('Bild fehlt');
      const blob = await f.read();
      return new Blob([blob], { type: /\.png$/.test(x.img) ? 'image/png' : 'image/jpeg' });
    };
  } else {
    data = JSON.parse(await file.text());
    imageOf = async (x) => dataUrlToBlob(x.img);
  }
  if (!BACKUP_APPS.includes(data.app)) throw new Error('keine Sicherung');
  for (const p of data.poses || []) if (!state.poses.includes(p)) state.poses.push(p);
  await savePoses();
  if (data.pointChoices && typeof data.pointChoices === 'object') {
    pointChoices = { ...data.pointChoices, ...pointChoices }; // eigene Auswahl im Browser hat Vorrang
    await setMeta('pointChoices', pointChoices);
  }
  let n = 0;
  for (const x of data.entries || []) {
    let blob;
    try {
      blob = await imageOf(x);
    } catch {
      continue;
    }
    const { thumb, ...rest } = x;
    try {
      await putEntry({ ...rest, img: await blobToStored(blob) });
    } catch {}
    n++;
  }
  await reload();
  return n;
}
