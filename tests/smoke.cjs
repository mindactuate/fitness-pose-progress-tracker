// Smoke-Test: liefert app/ über einen lokalen Webserver aus, öffnet die Seite in
// Chromium und prüft, dass die Posenerkennung (MediaPipe) fertig geladen ist.
// Aufruf: node tests/smoke.cjs   (oder SITE_DIR=_site node tests/smoke.cjs)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

// Standard: app/. In der CI wird der fertige Build (_site/) getestet, also genau das, was deployed wird.
const ROOT = path.resolve(__dirname, '..', process.env.SITE_DIR || 'app');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function serve() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (urlPath.endsWith('/')) file = path.join(file, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/`;
  // Simulierte Kamera, damit auch die Aufnahme in der App getestet wird
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const page = await browser.newPage();
  const errors = [];
  const loaded = new Set();
  page.on('requestfinished', (r) => loaded.add(new URL(r.url()).pathname));
  page.on('pageerror', (e) => errors.push(String(e)));
  // Fehlende Dateien (404 usw.) sind ein Fehler
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  // Die App soll ohne Drittanbieter auskommen (Datenschutz): jede externe Anfrage ist ein Fehler.
  const external = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1') external.push(r.url());
  });

  let ok = false;
  try {
    await page.goto(url);
    await page.waitForFunction(
      () => {
        const st = document.getElementById('st');
        return st && (st.textContent === 'Bereit.' || st.classList.contains('err'));
      },
      null,
      { timeout: 120000 },
    );
    const status = await page.textContent('#st');
    const isErr = await page.$eval('#st', (el) => el.classList.contains('err'));
    console.log(`Status nach dem Laden: ${status}`);

    // Ein Testbild hochladen: löst eine echte Posenerkennung aus und lädt damit
    // auch das Modell (pose_landmark_full.tflite) und die Grafikdateien.
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 360; c.height = 640;
      const x = c.getContext('2d');
      x.fillStyle = '#8899aa'; x.fillRect(0, 0, 360, 640);
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.setInputFiles('#file', { name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => document.getElementById('st').textContent === 'Foto geladen.', null, { timeout: 120000 });
    console.log('Status nach dem Testbild: Foto geladen.');
    const modelLoaded = [...loaded].some((p) => p.endsWith('pose_landmark_full.tflite'));
    console.log(`Modell geladen: ${modelLoaded ? 'ja' : 'nein'}`);

    // Aufnahme in der App: Kamera öffnen, 3 s aufnehmen, stoppen, Scan muss durchlaufen
    await page.click('#camOpen');
    await page.waitForFunction(() => !document.getElementById('camFit').hidden, null, { timeout: 30000 });
    console.log(`Kamera-Hinweis: ${await page.textContent('#camFit')}`);
    await page.selectOption('#camDelay', '0');
    await page.click('#camRecBtn');
    await page.waitForTimeout(3000);
    await page.click('#camRecBtn');
    await page.waitForFunction(() => /Fertig|nicht|leer/.test(document.getElementById('st').textContent), null, { timeout: 120000 });
    const recStatus = await page.textContent('#st');
    const camReleased = await page.$eval('#cam', (v) => v.srcObject === null);
    console.log(`Nach der Aufnahme: ${recStatus} (${await page.textContent('#meta')}) · Kamera freigegeben: ${camReleased ? 'ja' : 'nein'}`);
    const recOk = recStatus.startsWith('Fertig') && camReleased;

    const fontsLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      const st = Object.fromEntries([...document.fonts].map((f) => [f.family.replace(/"/g, ''), f.status]));
      return st['Inter'] === 'loaded' && st['Inter Tight'] === 'loaded';
    });
    console.log(`Schriften geladen: ${fontsLoaded ? 'ja' : 'nein'}`);
    if (external.length) console.error('Externe Anfragen:\n' + external.join('\n'));

    ok = !isErr && status === 'Bereit.' && modelLoaded && recOk && fontsLoaded && !external.length && errors.length === 0;
  } catch (e) {
    console.error(e);
  }
  if (errors.length) console.error('Seitenfehler:\n' + errors.join('\n'));
  await browser.close();
  server.close();
  console.log(ok ? 'Smoke-Test bestanden.' : 'Smoke-Test fehlgeschlagen.');
  process.exit(ok ? 0 : 1);
})();
