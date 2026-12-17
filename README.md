# fitness-pose-progress-tracker

Web-App, die lokal im Browser läuft: Sie extrahiert Fitness-Posen aus Progress-Videos und macht es so einfacher, den eigenen Fortschritt festzuhalten. Die Posenerkennung (MediaPipe Pose) und die Speicherung (IndexedDB) laufen vollständig auf dem Gerät. Es werden keine Bilder hochgeladen.

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `app/index.html` | die ganze App (HTML, CSS, JavaScript) |
| `app/mp/` | MediaPipe Pose 0.5.1675469404 (Laufzeit + Modell), Details in [`app/README.md`](app/README.md) |
| `app/fonts/` | selbst gehostete Schriften (keine Anfragen an Google Fonts) |
| `tests/smoke.cjs` | Smoke-Test in Chromium: Laden, Posenerkennung mit Testbild, Aufnahme mit simulierter Kamera, keine externen Anfragen |
| `.github/workflows/deploy.yml` | CI/CD: Test bei jedem PR, Deployment auf GitHub Pages bei Merge auf `main` |

## Lokal starten

    npm start          # startet python3 -m http.server auf http://localhost:8000

## Testen

    npm ci
    npx playwright install chromium
    npm test             # testet app/
    npm run test:site    # baut _site/ und testet genau das, was deployed wird

## Deployment

Jeder Push bzw. Merge auf `main` baut `_site/` (Inhalt von `app/` ohne README), testet diesen Build und veröffentlicht genau ihn auf GitHub Pages. Pull Requests werden nur gebaut und getestet.

Einmalige Einrichtung: **Settings → Pages → Build and deployment → Source: „GitHub Actions“**.
