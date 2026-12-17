// Ansicht „Posen & Daten“: Posen umbenennen, anlegen, löschen; Speicherstand; Sicherung.

import { $, status, esc, plural, isoDay, downloadBlob } from './util.js';
import {
  state, entriesOf, imageBytes, isPersistent, lastStoreError,
  addPose, renamePose, deletePose, reload, backupBlob, restoreBackup,
} from './store.js';
import { on } from './events.js';
import { whenShown, isShown } from './views.js';

function renderData() {
  $('plist').innerHTML = state.poses
    .map((p, i) => {
      const n = entriesOf(p).length;
      const question = n
        ? `Pose „${esc(p)}“ mit ${plural(n, 'Bild', 'Bildern')} endgültig löschen?`
        : `Pose „${esc(p)}“ löschen?`;
      return `<div class="prow"><input type="text" value="${esc(p)}" data-i="${i}" enterkeyhint="done" aria-label="Name der Pose ${i + 1}">` +
        `<span>${plural(n, 'Bild', 'Bilder')}</span><button data-del="${i}">Löschen</button>` +
        `<div class="prow ask" data-ask="${i}" hidden><span>${question}</span>` +
        `<button class="go" data-yes="${i}">Löschen</button><button data-no="${i}">Abbrechen</button></div></div>`;
    })
    .join('');

  let bytes = 0;
  for (const e of state.entries) bytes += imageBytes(e);
  $('storeTx').textContent =
    `${state.entries.length} Bilder gespeichert, zusammen etwa ${(bytes / 1e6).toFixed(1)} MB.` +
    (isPersistent()
      ? ''
      : ' Achtung: Dieser Browser lässt hier keinen dauerhaften Speicher zu' +
        (lastStoreError() ? ' (' + lastStoreError() + ')' : '') +
        '. Die Bilder gehen beim Schließen verloren, speichere unbedingt eine Sicherung.');
}

async function onRename(e) {
  const i = e.target.dataset.i;
  if (i == null) return;
  const from = state.poses[i], to = e.target.value.trim();
  if (!(await renamePose(from, to))) e.target.value = from;
}

async function onListClick(e) {
  const d = e.target.dataset;
  if (d.del != null) {
    $('plist').querySelectorAll('[data-ask]').forEach((x) => (x.hidden = x.dataset.ask !== d.del));
  } else if (d.no != null) {
    $('plist').querySelector(`[data-ask="${d.no}"]`).hidden = true;
  } else if (d.yes != null) {
    const p = state.poses[+d.yes];
    await deletePose(p);
    status(`Pose „${p}“ gelöscht.`);
  }
}

async function onAddPose() {
  const name = $('newPose').value.trim();
  if (!(await addPose(name))) return;
  $('newPose').value = '';
  await reload();
}

async function onBackup() {
  status('Erstelle Sicherung …');
  const ok = downloadBlob(`Koerper-Verlauf-Sicherung-${isoDay(new Date())}.json`, await backupBlob());
  status(ok ? 'Sicherung angeboten.' : 'Speichern ist hier nicht möglich.', !ok);
}

async function onRestore(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const n = await restoreBackup(f);
    status(n + ' Bilder aus der Sicherung geladen.');
  } catch {
    status('Diese Datei ist keine gültige Sicherung.', true);
  }
}

export function initData() {
  $('plist').addEventListener('change', onRename);
  $('plist').addEventListener('click', onListClick);
  $('newPose').addEventListener('keydown', (e) => e.key === 'Enter' && $('addPose').click());
  $('addPose').addEventListener('click', onAddPose);
  $('backup').addEventListener('click', onBackup);
  $('restore').addEventListener('change', onRestore);
  whenShown('data', renderData);
  on('data-changed', () => isShown('data') && renderData());
}
