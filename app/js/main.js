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
import { handleFile } from './scan.js';
import { initReview } from './review.js';
import { initCamera, closeCamera } from './camera.js';
import { initCompare } from './compare.js';
import { initEditor } from './editor.js';
import { initData } from './data.js';

initViews();
initReview();
initCamera();
initCompare();
initEditor();
initData();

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

await openStore();
await reload();
const poseReady = await initPose();
status(poseReady ? 'Bereit.' : 'Die Posenerkennung ließ sich nicht laden. Bilder kannst du über „Selbst wählen“ von Hand übernehmen.', !poseReady);
