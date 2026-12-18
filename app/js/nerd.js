// „Technische Details“ unter „Posen & Daten“: was die App gemessen und entschieden hat.

import { $, esc, fmtNum, plural } from './util.js';
import { state, entriesOf, examplesOf, imageBytes, isPersistent } from './store.js';
import { stats } from './stats.js';
import { GPU_FAST_MS } from './detect.js';
import { whenShown, isShown } from './views.js';
import { on } from './events.js';

const ms = (v) => (v == null ? '–' : `${fmtNum(v, v < 10 ? 1 : 0)} ms`);
const sec = (v) => `${fmtNum(v, v < 10 ? 1 : 0)} s`;
const mb = (bytes) => (bytes >= 1e9 ? `${fmtNum(bytes / 1e9, 1)} GB` : `${fmtNum(bytes / 1e6, bytes < 1e7 ? 1 : 0)} MB`);

function initRows() {
  const i = stats.init;
  if (!i) return [['Status', 'wird geladen …']];
  const where = i.chosen === 'GPU' ? 'Grafikkarte (GPU)' : i.chosen === 'CPU' ? 'Prozessor (CPU)' : 'nicht verfügbar';
  const gpu = i.gpuMs != null ? ms(i.gpuMs) : `nicht verfügbar${i.gpuError ? ` (${esc(i.gpuError)})` : ''}`;
  const cpu =
    i.cpuMs != null
      ? ms(i.cpuMs)
      : i.cpuError
        ? `nicht verfügbar (${esc(i.cpuError)})`
        : `nicht gemessen, die GPU war schnell genug (unter ${GPU_FAST_MS} ms)`;
  const d = stats.detections;
  return [
    ['Bibliothek', 'MediaPipe Tasks Vision 1.4.0, Modell „pose_landmarker_full“'],
    ['Rechnet auf', `<b>${where}</b>`],
    ['Messung beim Start (je Bild, leeres Testbild)', `GPU: ${gpu} · CPU: ${cpu}`],
    ['Laden von Bibliothek und Modell', i.loadMs != null ? sec(i.loadMs / 1000) : '–'],
    ['Erkennungen seit dem Start', d.n ? `${d.n}, im Mittel ${ms(d.ms / d.n)}` : 'noch keine'],
  ];
}

function scanRows() {
  const s = stats.scan;
  if (!s) return [['Letzter Scan', 'in dieser Sitzung noch keiner']];
  const how =
    s.playedTo >= s.duration - s.step
      ? 'beim Abspielen (Schnelldurchlauf)'
      : s.playedTo > 0
        ? `bis ${sec(s.playedTo)} beim Abspielen, danach durch Springen`
        : 'durch Springen von Bild zu Bild';
  return [
    ['Video', `${s.width}×${s.height}, ${sec(s.duration)}, ${fmtNum(s.fps, 0)} Bilder/s (${s.fpsSource}), ${mb(s.sizeMB * 1e6)}`],
    ['Abgetastet', `${s.samples} Bilder, alle ${fmtNum(s.step, 2)} s, ${how}; Person erkannt in ${s.withPerson}`],
    ['Dauer', `Posen suchen ${sec(s.sampleSec)} (${fmtNum(s.duration / Math.max(0.1, s.sampleSec), 1)}-fache Echtzeit), gesamt ${sec(s.totalSec)}`],
    ['Ergebnis', `${plural(s.held, 'gehaltener Abschnitt', 'gehaltene Abschnitte')}, Vorschläge für ${plural(s.posesFound, 'Pose', 'Posen')}, ${s.extras} weitere`],
  ];
}

async function storageRows() {
  let bytes = 0;
  for (const e of state.entries) bytes += imageBytes(e);
  const rows = [
    ['Gespeichert', `${plural(state.entries.length, 'Bild', 'Bilder')} in ${plural(state.poses.length, 'Pose', 'Posen')}, zusammen ${mb(bytes)}`],
    [
      'Beispiele für die Zuordnung',
      state.poses.map((p) => `${esc(p)}: ${examplesOf(p).length}`).join(' · ') + ' (höchstens 12 je Pose)',
    ],
    ['Datenbank', isPersistent() ? 'IndexedDB im Browser' : 'nur Arbeitsspeicher (geht beim Schließen verloren)'],
  ];
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.quota) rows.push(['Speicher des Browsers', `belegt ${mb(est.usage || 0)} von ${mb(est.quota)}`]);
    const kept = await navigator.storage?.persisted?.();
    if (kept != null) rows.push(['Vor automatischem Löschen geschützt', kept ? 'ja' : 'nein (der Browser darf bei Platzmangel aufräumen)']);
  } catch {}
  return rows;
}

function appRows() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return [
    ['Offline nutzbar', document.documentElement.dataset.offline === 'ja' ? 'ja, alle Dateien im Zwischenspeicher' : 'noch nicht vollständig zwischengespeichert'],
    ['Als App installiert', standalone ? 'ja' : 'nein, läuft im Browser'],
    ['Bildschirm', `${screen.width}×${screen.height}, Pixeldichte ${fmtNum(devicePixelRatio, devicePixelRatio % 1 ? 2 : 0)}`],
    ['Kerne', navigator.hardwareConcurrency ? String(navigator.hardwareConcurrency) : '–'],
  ];
}

const table = (title, rows) =>
  `<h3>${title}</h3><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;

async function renderNerd() {
  if (!$('nerd').open) return;
  const storage = await storageRows();
  $('nerdBody').innerHTML =
    table('Posenerkennung', initRows()) + table('Letzter Video-Scan', scanRows()) + table('Speicher', storage) + table('App', appRows());
}

export function initNerd() {
  $('nerd').addEventListener('toggle', renderNerd);
  whenShown('data', renderNerd);
  on('data-changed', () => isShown('data') && renderNerd());
}
