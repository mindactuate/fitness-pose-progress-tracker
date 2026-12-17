# Körper-Verlauf

Web-App für Fortschrittsfotos: Progress-Video laden, pro Pose das beste Bild wählen, Termine einer Pose im gleichen Maßstab vergleichen. Läuft komplett im Browser, ohne Server.

## Dateien

- `index.html`: die ganze App (HTML, CSS, JavaScript in einer Datei)
- `mp/`: MediaPipe Pose (Legacy-Lösung `@mediapipe/pose` 0.5.1675469404 von npm)
  - `pose.js`, `*_wasm_bin.js`, `*.wasm`: Laufzeit
  - `pose_solution_packed_assets_loader.js`: leicht angepasst (Hook `window.__mpBin` in `fetchRemotePackage`)
  - `*.b64.txt`: Modell- und Datendateien als Base64-Text (`pose_landmark_full.tflite`, `pose_web.binarypb`, `pose_solution_packed_assets.data`). Die Artifact-Umgebung liefert diese Dateitypen nicht aus. Ein kleiner Shim in `index.html` fängt die Anfragen ab und dekodiert die Textdateien.

## Lokal starten

Die Seite muss über einen Webserver laufen, nicht per `file://`:

    python3 -m http.server 8000

Dann http://localhost:8000 öffnen.

Mit einem normalen Webserver lassen sich auch die Original-Binärdateien aus dem npm-Paket verwenden. Dann kann der Base64-Shim in `index.html` und der Hook im Loader entfallen.

## Speicher

IndexedDB-Datenbank `koerper-verlauf` mit den Tabellen `entries` (ein Eintrag pro Bild: JPEG als ArrayBuffer, Datum, Pose, Körperpunkte, Pose-Fingerabdruck, Feinkorrektur, Kamera) und `meta` (Liste der Posen). Sicherung und Wiederherstellung laufen als JSON-Datei mit Base64-Bildern.

## Ablauf in Kürze

1. Video mit 2,5 bis 4 Bildern pro Sekunde abtasten, MediaPipe-Punkte erkennen, Pose-Fingerabdruck bilden (11 Punkte relativ zur Rumpfmitte, in Rumpflängen).
2. Gehaltene Abschnitte finden (geringe Änderung von Bild zu Bild, mindestens etwa 1 s).
3. Pro gespeicherter Pose die ähnlichsten und ruhigsten Bilder vorschlagen. Ohne Beispiele greifen grobe Regeln.
4. Bestes Bild: ±2 Videobilder um den Kandidaten, das schärfste nach Laplace-Varianz.
5. Ausrichtung: Ähnlichkeitstransformation (Skalierung, Verschiebung, optional Drehung) nach kleinsten Quadraten über die gewählten Punkte, dazu die manuelle Feinkorrektur.
