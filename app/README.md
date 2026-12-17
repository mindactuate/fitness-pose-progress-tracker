# Körper-Verlauf

Web-App für Fortschrittsfotos: Progress-Video aufnehmen oder laden, pro Pose das beste Bild wählen, Termine einer Pose im gleichen Maßstab vergleichen. Läuft komplett im Browser, ohne Server und ohne Drittanbieter.

## Dateien

- `index.html`: die ganze App (HTML, CSS, JavaScript in einer Datei)
- `mp/`: MediaPipe Pose (Legacy-Lösung `@mediapipe/pose` 0.5.1675469404 von npm, unverändert)
  - `pose.js`, `*_wasm_bin.js`, `*.wasm`: Laufzeit
  - `pose_landmark_full.tflite`, `pose_web.binarypb`, `pose_solution_packed_assets*`: Modell und Daten
- `fonts/`: Inter und Inter Tight (variable, Latin-Untermenge, SIL Open Font License), selbst gehostet statt Google Fonts

## Lokal starten

Die Seite muss über einen Webserver laufen, nicht per `file://`:

    python3 -m http.server 8000

Dann http://localhost:8000 öffnen. Die Kamera-Aufnahme braucht einen sicheren Kontext (HTTPS oder `localhost`).

## Speicher

IndexedDB-Datenbank `koerper-verlauf` mit den Tabellen `entries` (ein Eintrag pro Bild: JPEG als ArrayBuffer, Datum, Pose, Körperpunkte, Pose-Fingerabdruck, Feinkorrektur, Kamera) und `meta` (Liste der Posen). Sicherung und Wiederherstellung laufen als JSON-Datei mit Base64-Bildern.

## Ablauf in Kürze

1. Video laden oder in der App aufnehmen. Bei der Aufnahme liegt das letzte Bild einer Pose halbtransparent als Vorlage über der Kamera. Eine Live-Prüfung meldet, ob Kopf und Füße im Bild sind, und es gibt einen Selbstauslöser mit Signalton. Die Aufnahme (MP4 oder WebM, je nach Browser) läuft danach durch denselben Scan wie ein geladenes Video.
2. Video mit 2,5 bis 4 Bildern pro Sekunde abtasten, MediaPipe-Punkte erkennen, Pose-Fingerabdruck bilden (11 Punkte relativ zur Rumpfmitte, in Rumpflängen).
3. Gehaltene Abschnitte finden (geringe Änderung von Bild zu Bild, mindestens etwa 1 s).
4. Pro gespeicherter Pose die ähnlichsten und ruhigsten Bilder vorschlagen. Ohne Beispiele greifen grobe Regeln. Sichere Treffer sind vorausgewählt, unsichere als „Bitte prüfen“ markiert, sodass meist ein Klick auf „Auswahl speichern“ reicht.
5. Bestes Bild: ±2 Videobilder um den Kandidaten, das schärfste nach Laplace-Varianz.
6. Ausrichtung: Ähnlichkeitstransformation (Skalierung, Verschiebung, optional Drehung) nach kleinsten Quadraten über die gewählten Punkte, dazu die manuelle Feinkorrektur.
