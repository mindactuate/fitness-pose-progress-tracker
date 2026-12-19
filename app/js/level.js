// Wasserwaage für Schritt 1 der Aufnahme: Lage des Handys aus den Lagesensoren (deviceorientation).
//
// Aus beta und gamma ergibt sich die Richtung „oben“ in Gerätekoordinaten (x nach rechts, y zur
// Oberkante, z aus dem Bildschirm heraus). Daraus zwei Winkel:
//   pitch  Neigung: wie weit der Bildschirm nach oben schaut (positiv: Oberkante kippt nach hinten)
//   roll   Drehung in der Bildschirmebene (0 = hochkant gerade, ±90 = quer)
// Über die Gravitation zu gehen statt direkt über gamma vermeidet die Sprünge von gamma, wenn das
// Handy aufrecht steht (beta ≈ 90°).

/** Toleranz in Grad: darunter gilt das Handy als ausgerichtet. */
export const LEVEL_TOL = 1;

const rad = Math.PI / 180;

/** Richtung „oben“ in Gerätekoordinaten aus beta und gamma (Grad), Länge 1. */
export function upVector(beta, gamma) {
  const b = beta * rad, g = gamma * rad;
  return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}

/** {pitch, roll} in Grad aus der Richtung „oben“. */
export function tiltOf([x, y, z]) {
  const n = Math.hypot(x, y, z) || 1;
  return { pitch: Math.asin(Math.max(-1, Math.min(1, z / n))) / rad, roll: Math.atan2(x, y) / rad };
}

/** Winkel auf -180 … 180. */
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

/** Ohne gespeicherte Lage: senkrecht, und gerade hochkant oder quer, je nachdem, was näher ist. */
export const uprightTarget = (now) => ({ pitch: 0, roll: wrap(Math.round(now.roll / 90) * 90) });

const fmt = (v) => Math.abs(v).toFixed(1).replace('.', ',');

/**
 * Lage mit dem Ziel vergleichen. Die Richtungen gelten für den, der auf den Bildschirm schaut.
 * Ergebnis: {dp, dr, ok, text}; dr ist auch der Winkel, um den die Linie der Wasserwaage
 * gedreht gezeigt wird (sie bleibt dann waagerecht wie der echte Horizont).
 */
export function compareTilt(now, target, tol = LEVEL_TOL) {
  const dp = now.pitch - target.pitch, dr = wrap(now.roll - target.roll);
  const parts = [];
  if (Math.abs(dp) > tol) parts.push(`oben ${fmt(dp)}° ${dp > 0 ? 'zu dir' : 'von dir weg'} kippen`);
  // Im Uhrzeigersinn gedreht (Oberkante nach rechts) wird roll kleiner
  if (Math.abs(dr) > tol) parts.push(`oben ${fmt(dr)}° nach ${dr < 0 ? 'links' : 'rechts'} drehen`);
  const ok = !parts.length;
  return { dp, dr, ok, text: ok ? '' : parts.join(' · ') };
}

// ---------- Sensor

let up = null;
let listener = null;

/**
 * Zugriff auf die Lagesensoren anfragen. iOS fragt nur nach einem Tipp, deshalb direkt im
 * Klick aufrufen (vor dem ersten await). Ergebnis: Promise<boolean>.
 */
export function requestLevel() {
  const ask = window.DeviceOrientationEvent?.requestPermission;
  if (typeof ask !== 'function') return Promise.resolve(!!window.DeviceOrientationEvent);
  try {
    return ask.call(window.DeviceOrientationEvent).then((r) => r === 'granted', () => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** Sensor starten; onChange(tilt) bei jeder Änderung (geglättet). */
export function startLevel(onChange) {
  stopLevel();
  up = null;
  listener = (e) => {
    if (e.beta == null || e.gamma == null) return;
    const v = upVector(e.beta, e.gamma);
    // leicht glätten, damit die Anzeige nicht zittert
    up = up ? up.map((u, i) => u * 0.7 + v[i] * 0.3) : v;
    onChange(tiltOf(up));
  };
  addEventListener('deviceorientation', listener);
}

export function stopLevel() {
  if (listener) removeEventListener('deviceorientation', listener);
  listener = null;
  up = null;
}

/** Aktuelle Lage oder null (kein Sensor, noch kein Messwert). */
export const currentTilt = () => (up ? tiltOf(up) : null);
