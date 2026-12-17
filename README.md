# fitness-pose-progress-tracker

**Körper-Verlauf** ist eine Web-App, die Fitness-Posen aus Progress-Videos extrahiert, damit du deinen Fortschritt ohne Aufwand festhalten kannst. Posenerkennung (MediaPipe Pose) und Speicherung (IndexedDB) laufen vollständig auf dem Gerät, es werden keine Bilder hochgeladen.

**Live:** https://mindactuate.github.io/fitness-pose-progress-tracker/

Bedienung, Aufbau der App und Datenmodell stehen in [`app/README.md`](app/README.md).

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `app/` | die App: `index.html`, `css/`, `js/` (ES-Module, ohne Build-Schritt), `mp/` (MediaPipe), `fonts/` |
| `tests/app.spec.cjs` | Ende-zu-Ende-Tests: Laden, Foto übernehmen, Vergleichen, Editor, Posen verwalten, Sicherung, Neuladen, Aufnahme mit simulierter Kamera, kein Überlauf auf dem Handy |
| `tests/person.spec.cjs` | Tests mit echtem Personenfoto (MediaPipe-Testbild, wird bei Bedarf geladen): Regelvorschlag und Lernen aus gespeicherten Bildern |
| `tests/fixtures.cjs` | gemeinsame Helfer; jeder Test schlägt fehl bei JavaScript-Fehlern, HTTP-Fehlern oder Anfragen an fremde Server |
| `tests/serve.cjs` | kleiner statischer Server für die Tests |
| `playwright.config.cjs` | zwei Projekte: `desktop` (Chrome) und `mobile` (Pixel 7) |
| `.github/workflows/deploy.yml` | CI/CD: Tests bei jedem PR, Deployment auf GitHub Pages bei Merge auf `main` |

## Lokal starten

    npm start          # http://localhost:8000

## Testen

    npm ci
    npx playwright install chromium
    npm test                      # testet app/ (desktop + mobile)
    npm test -- --project=mobile  # nur die Handy-Ansicht
    npm run test:site             # baut _site/ und testet genau das, was deployed wird

Die Personentests laden einmalig ein Testbild von `storage.googleapis.com` nach `tests/.cache/`. Ohne Netz werden sie übersprungen.

## Deployment

Jeder Push bzw. Merge auf `main` baut `_site/` (Inhalt von `app/` ohne README), testet diesen Build und veröffentlicht genau ihn auf GitHub Pages. Pull Requests werden nur gebaut und getestet.

Einmalige Einrichtung: **Settings → Pages → Build and deployment → Source: „GitHub Actions“**.
