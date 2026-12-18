// Umschalten zwischen den drei Ansichten (Hinzufügen, Vergleichen, Posen & Daten).

import { $ } from './util.js';

const VIEWS = ['add', 'cmp', 'data'];
const onShow = new Map();
let current = 'add';

/** Funktion, die beim Einblenden einer Ansicht läuft (mehrere je Ansicht möglich). */
export function whenShown(view, fn) {
  if (!onShow.has(view)) onShow.set(view, []);
  onShow.get(view).push(fn);
}

export const isShown = (view) => current === view;

export function show(view) {
  current = view;
  document.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  for (const v of VIEWS) $('v-' + v).hidden = v !== view;
  for (const fn of onShow.get(view) || []) fn();
}

export function initViews() {
  document.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));
  // Verweise auf einen Abschnitt in „Posen & Daten“ (z. B. Datenschutz)
  document.querySelectorAll('[data-goto]').forEach((b) =>
    b.addEventListener('click', () => {
      show('data');
      $(b.dataset.goto).scrollIntoView({ block: 'start' });
    }),
  );
}
