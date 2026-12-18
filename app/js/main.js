// Einstiegspunkt: Module verdrahten, Speicher öffnen, Posenerkennung laden.
//
// Aufbau (siehe README):
//   util, events, views          Hilfen, Ereignisse, Ansichten
//   store                        IndexedDB, Bilder, Sicherung
//   detect, video, frames        MediaPipe, Video-Element, Einzelbilder übernehmen
//   session, scan, review        Video/Foto auswerten, Vorschläge prüfen, speichern
//   camera                       Aufnahme in der App
//   align, compare, editor       Ausrichtung, Vergleich, Editor
//   data                         Posen & Daten

import { $, status } from './util.js';
import { initViews } from './views.js';
import { openStore, reload } from './store.js';
import { initPose } from './detect.js';
import { upgradePoints } from './upgrade.js';
import { handleFile } from './scan.js';
import { unlockVideo, startLoading } from './video.js';
import { initReview } from './review.js';
import { initCamera, closeCamera } from './camera.js';
import { initCompare } from './compare.js';
import { initEditor } from './editor.js';
import { initData } from './data.js';
import { initNerd } from './nerd.js';

initViews();
initReview();
initCamera();
initCompare();
initEditor();
initData();
initNerd();

// Navigation erst festheften, wenn die Seite unter ihr weiterscrollt (siehe base.css)
const navEl = document.querySelector('nav');
let navTop = 0;
function stickNav() {
  const root = document.documentElement;
  if (!root.classList.contains('navstick')) navTop = navEl.offsetTop;
  root.classList.toggle('navstick', scrollY > navTop);
}
addEventListener('scroll', stickNav, { passive: true });
addEventListener('resize', () => {
  document.documentElement.classList.remove('navstick');
  stickNav();
});
stickNav();

// iOS lädt Videos nur nach einem Tipp: das Video-Element beim ersten Tipp freischalten
for (const type of ['touchend', 'click']) document.addEventListener(type, unlockVideo, { capture: true, passive: true });
$('scanUnblock').addEventListener('click', () => {
  startLoading();
  $('scanUnblock').hidden = true;
});

$('file').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  closeCamera();
  handleFile(f);
});

// Tastatur schließen (iOS zeigt bei Textfeldern keinen Fertig-Knopf)
const isTextInput = (el) => el?.matches?.('input[type=text],input[type=date]');
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && isTextInput(e.target)) setTimeout(() => e.target.blur(), 0);
});
document.addEventListener('pointerdown', (e) => {
  const a = document.activeElement;
  if (isTextInput(a) && !e.target.closest('input,button,select,label')) a.blur();
});

// ---------- Als App: Service Worker, Installieren, Teilen

const sw = 'serviceWorker' in navigator ? navigator.serviceWorker.register('sw.js').catch(() => null) : Promise.resolve(null);

// Chrome/Edge/Android bieten die Installation an; Safari nicht (dort: Teilen → Zum Home-Bildschirm)
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('install').hidden = false;
});
addEventListener('appinstalled', () => ($('install').hidden = true));
$('install').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  $('install').hidden = true;
});

/** Datei, die über das Teilen-Menü an die App geschickt wurde (siehe sw.js), übernehmen. */
async function takeSharedFile() {
  if (!new URLSearchParams(location.search).has('geteilt')) return;
  history.replaceState(null, '', location.pathname);
  try {
    const key = new URL('geteilte-datei', location.href).href;
    const cache = await caches.open('kv-geteilt');
    const res = await cache.match(key);
    if (!res) return status('Die geteilte Datei kam nicht an. Wähle sie bitte über „Progress-Video wählen“.', true);
    const blob = await res.blob();
    await cache.delete(key);
    const name = decodeURIComponent(res.headers.get('X-Name') || 'video');
    await handleFile(new File([blob], name, { type: blob.type, lastModified: Date.now() }));
  } catch {
    status('Die geteilte Datei ließ sich nicht öffnen.', true);
  }
}

/** Alles, was die Seite geladen hat (auch Modell und WASM), für den Offline-Start vormerken. */
async function cacheForOffline() {
  const reg = await sw;
  if (!reg) return;
  await navigator.serviceWorker.ready;
  const urls = [location.href.split(/[?#]/)[0], ...performance.getEntriesByType('resource').map((e) => e.name)];
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.cached) document.documentElement.dataset.offline = 'ja';
  });
  reg.active?.postMessage({ cache: urls.filter((u) => u.startsWith(location.origin)) });
}

await openStore();
await reload();
const poseReady = await initPose();
// Einmalig: gespeicherte Bilder bekommen die neuen Punkte (Kniemitte, Halsgrube)
if (poseReady) await upgradePoints((i, n) => status(`Ergänze die neuen Ausrichtungspunkte in gespeicherten Bildern … ${i} von ${n}`));
status(poseReady ? 'Bereit.' : 'Die Posenerkennung ließ sich nicht laden. Bilder kannst du über „Im Video suchen“ von Hand übernehmen.', !poseReady);
cacheForOffline();
await takeSharedFile();
