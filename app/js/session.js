// Zustand des aktuellen Videos bzw. Fotos, solange die Vorschläge geprüft werden.
//
// picks:  Map Pose → {cands: Kandidat[], sel: Index oder -1, touched: von Hand gewählt}
// extras: [{c: Kandidat}]  gehaltene Posen, die zu keiner gespeicherten passen
//
// Kandidat (siehe frames.js capture): {t, blob, thumb, W, H, lm, d, pts, score, rule, custom}

export const session = {
  /** {duration, file, image: true bei Fotos} oder null */
  source: null,
  picks: new Map(),
  extras: [],
  scanning: false,
  /** Objektiv laut Video-Metadaten */
  lens: '',
  /** In der App aufgenommenes Video (File), bis die Auswahl gespeichert ist; sonst null */
  recorded: null,
  /** Lage des Handys beim Start der Aufnahme in der App ({pitch, roll} in Grad) oder null */
  tilt: null,
};

export function resetSession() {
  session.picks = new Map();
  session.extras = [];
}

/** Auswahl-Eintrag einer Pose (wird bei Bedarf angelegt). */
export function pickOf(pose) {
  if (!session.picks.has(pose)) session.picks.set(pose, { cands: [], sel: -1 });
  return session.picks.get(pose);
}
