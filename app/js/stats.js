// Technische Details für Neugierige: was die App gemessen und entschieden hat.
// Nur im Arbeitsspeicher; angezeigt unter „Posen & Daten“ → „Technische Details“.

export const stats = {
  /** Start der Posenerkennung: {loadMs, gpuMs, cpuMs, gpuError, cpuError, chosen} */
  init: null,
  /** Erkennungen seit dem Start: Anzahl und Gesamtdauer in ms */
  detections: { n: 0, ms: 0 },
  /** Letzter Video-Scan */
  scan: null,
};
