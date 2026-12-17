// Minimaler Ereignis-Verteiler. Er entkoppelt die Module voneinander:
// z. B. meldet der Editor „neu zeichnen“, ohne den Vergleich direkt zu importieren.
//
// Ereignisse:
//   data-changed            Einträge/Posen wurden neu geladen (store.reload)
//   compare:redraw          Vergleichsbild neu zeichnen
//   compare:drawn           Vergleichsbild wurde gezeichnet
//   compare:focus  {pose}   Vergleich auf diese Pose stellen (nach dem Speichern)
//   editor:open    {id}     Editor für diesen Eintrag öffnen
//   pose:renamed   {from,to}
//   pose:deleted   {pose}

const listeners = new Map();

export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name).add(fn);
}

export function emit(name, detail) {
  for (const fn of listeners.get(name) || []) fn(detail);
}
