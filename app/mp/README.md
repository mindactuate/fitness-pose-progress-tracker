# MediaPipe

- `tasks-vision-1.4.0/`: `@mediapipe/tasks-vision` 1.4.0 von npm, unverändert (Apache License 2.0, © Google LLC).
  Seit Version 1.0 sendet die Bibliothek Nutzungsstatistiken an `odml.pa.googleapis.com`, siehe Abschnitt
  „Datenschutz“ in `app/README.md`.
- `pose_landmarker_full.task`: Modell „Pose Landmarker (Full)“, float16, von
  https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
  (Apache License 2.0).

Beim Aktualisieren den Ordnernamen mit der Version ändern und in `sw.js` den Namen des Zwischenspeichers
(`kv-assets-vN`) hochzählen, damit installierte Apps die neuen Dateien holen.
