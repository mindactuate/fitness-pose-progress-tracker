// Ansicht „Posen & Daten“: Posen umbenennen, anlegen, löschen; Termine mit ihren Bildern (einzeln
// oder ganz löschen); Speicherstand; Sicherung.

import { $, status, esc, plural, isoDay, fmtDate, downloadBlob } from './util.js';
import {
  state, entriesOf, imageBytes, isPersistent, lastStoreError, thumbUrl,
  addPose, renamePose, deletePose, deleteEntry, reload, backupBlob, restoreBackup,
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
        `<div class="ask" data-ask="${i}" hidden><span>${question}</span>` +
        `<button class="go" data-yes="${i}">Löschen</button><button data-no="${i}">Abbrechen</button></div></div>`;
    })
    .join('');

  renderDays();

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

// ---------- Termine

/** Aufgeklappte Termine bleiben beim Neuzeichnen offen */
const openDays = new Set();

/** Bilder nach Aufnahmedatum gruppiert, neuester Termin zuerst; innerhalb in Reihenfolge der Posen. */
function days() {
  const map = new Map();
  for (const e of state.entries) {
    if (!map.has(e.date || '')) map.set(e.date || '', []);
    map.get(e.date || '').push(e);
  }
  const order = (e) => (state.poses.includes(e.pose) ? state.poses.indexOf(e.pose) : 1e3);
  return [...map]
    .sort(([a], [b]) => (b || '0').localeCompare(a || '0'))
    .map(([day, list]) => ({ day, list: list.sort((x, y) => order(x) - order(y) || x.created - y.created) }));
}

function renderDays() {
  const all = days();
  if (!all.length) {
    $('dlist').innerHTML = '<p class="hint">Noch keine Bilder gespeichert.</p>';
    return;
  }
  $('dlist').innerHTML = all
    .map(({ day, list }) => {
      const poses = [...new Set(list.map((e) => e.pose))];
      const thumbs = list.slice(0, 4).map((e) => `<img src="${thumbUrl(e)}" alt="">`).join('');
      const imgs = list
        .map(
          (e) =>
            `<div class="dimg" data-id="${e.id}"><img src="${thumbUrl(e)}" alt=""><span>${esc(e.pose)}</span>` +
            `<button data-delimg="${e.id}">Löschen</button>` +
            `<div class="dask" hidden><button class="go" data-yesimg="${e.id}">Löschen</button><button data-noimg="${e.id}">Behalten</button></div></div>`,
        )
        .join('');
      const name = fmtDate(day);
      return (
        `<details class="drow" data-day="${day}"${openDays.has(day) ? ' open' : ''}>` +
        `<summary><span class="dhead"><b>${name}</b><small>${plural(list.length, 'Bild', 'Bilder')} · ${esc(poses.join(', '))}</small></span>` +
        `<span class="dthumbs">${thumbs}</span></summary>` +
        `<div class="dbody"><div class="dimgs">${imgs}</div>` +
        `<div class="row"><button data-delday="${day}">Ganzen Termin löschen</button></div>` +
        `<div class="ask" data-askday="${day}" hidden><span>Termin ${name} mit ${plural(list.length, 'Bild', 'Bildern')} endgültig löschen?</span>` +
        `<button class="go" data-yesday="${day}">Termin löschen</button><button data-noday="${day}">Abbrechen</button></div></div></details>`
      );
    })
    .join('');
}

async function onDaysClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  const tile = b.closest('.dimg');
  if (d.delimg) {
    // Rückfrage direkt am Bild
    $('dlist').querySelectorAll('.dimg').forEach((x) => {
      x.classList.toggle('asking', x === tile);
      x.querySelector('.dask').hidden = x !== tile;
    });
  } else if (d.noimg) {
    tile.classList.remove('asking');
    tile.querySelector('.dask').hidden = true;
  } else if (d.yesimg) {
    const entry = state.entries.find((x) => x.id === d.yesimg);
    const ok = await deleteEntry(d.yesimg).then(() => true, () => false);
    await reload();
    if (!ok) status('Das Bild ließ sich nicht löschen. Lade die Seite neu und versuch es noch einmal.');
    else status(entry ? `Bild „${entry.pose}“ vom ${fmtDate(entry.date)} gelöscht.` : 'Bild gelöscht.');
  } else if (d.delday != null) {
    b.closest('.dbody').querySelectorAll('.dimg').forEach((x) => {
      x.classList.remove('asking');
      x.querySelector('.dask').hidden = true;
    });
    b.closest('.row').hidden = true;
    $('dlist').querySelector(`[data-askday="${d.delday}"]`).hidden = false;
  } else if (d.noday != null) {
    const ask = $('dlist').querySelector(`[data-askday="${d.noday}"]`);
    ask.hidden = true;
    ask.previousElementSibling.hidden = false;
  } else if (d.yesday != null) {
    const list = state.entries.filter((x) => (x.date || '') === d.yesday);
    let failed = 0;
    for (const x of list) await deleteEntry(x.id).catch(() => failed++);
    if (!failed) openDays.delete(d.yesday);
    await reload();
    if (failed) status(`${plural(failed, 'Bild', 'Bilder')} von ${fmtDate(d.yesday)} ließen sich nicht löschen. Lade die Seite neu und versuch es noch einmal.`);
    else status(`Termin ${fmtDate(d.yesday)} gelöscht (${plural(list.length, 'Bild', 'Bilder')}).`);
  }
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
  const ok = downloadBlob(`Pose-Progress-Sicherung-${isoDay(new Date())}.zip`, await backupBlob());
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
  $('dlist').addEventListener('click', onDaysClick);
  $('dlist').addEventListener(
    'toggle',
    (e) => {
      const day = e.target.dataset?.day;
      if (day == null) return;
      if (e.target.open) openDays.add(day);
      else openDays.delete(day);
    },
    true, // „toggle“ steigt nicht auf
  );
  $('backup').addEventListener('click', onBackup);
  $('restore').addEventListener('change', onRestore);
  whenShown('data', renderData);
  on('data-changed', () => isShown('data') && renderData());
}
