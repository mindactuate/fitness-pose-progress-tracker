// Gemeinsame Test-Hilfen.
// Jeder Test schlägt fehl, wenn die Seite JavaScript-Fehler wirft, eine Datei nicht
// findet (HTTP >= 400), einen fremden Server anfragt (Datenschutz) oder gegen die
// Content-Security-Policy verstößt.
//
// Einzige erlaubte Ausnahme: die Nutzungsstatistik von MediaPipe an Google (in App und README
// gekennzeichnet). Die Tests fangen sie ab, statt sie zu senden, und prüfen, dass sie klein ist
// und keine Bilddaten enthält.
const base = require('@playwright/test');

const TELEMETRY = /^https:\/\/odml\.pa\.googleapis\.com\/v1\/log$/;

const test = base.test.extend({
  page: async ({ page }, use) => {
    const problems = [];
    await page.context().route(TELEMETRY, async (route) => {
      const req = route.request();
      const body = req.postDataBuffer() || Buffer.alloc(0);
      if (req.method() !== 'POST') problems.push(`Telemetrie: unerwartete Methode ${req.method()}`);
      if (body.length > 4096) problems.push(`Telemetrie: ${body.length} Bytes, mehr als erwartet`);
      const jpeg = body.includes(Buffer.from([0xff, 0xd8, 0xff]));
      const png = body.includes(Buffer.from('89504e47', 'hex'));
      if (jpeg || png) problems.push('Telemetrie enthält Bilddaten');
      await route.fulfill({ status: 200, body: '' });
    });
    page.on('pageerror', (e) => problems.push(`Seitenfehler: ${e}`));
    page.on('response', (r) => {
      if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
    });
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1' && !TELEMETRY.test(r.url())) problems.push(`Externe Anfrage: ${r.url()}`);
    });
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) problems.push(`CSP: ${m.text()}`);
    });
    await use(page);
    base.expect(problems, problems.join('\n')).toEqual([]);
  },
});
const { expect } = base;

/** Öffnet die App und wartet, bis die Posenerkennung bereit ist. */
async function openApp(page) {
  await page.goto('./');
  await expect(page.locator('#st')).toHaveText('Bereit.', { timeout: 60_000 });
}

/** Erzeugt im Browser ein einfarbiges Testbild (ohne Person) als PNG. */
async function syntheticPng(page, color = '#8899aa', w = 360, h = 640) {
  const b64 = await page.evaluate(
    ([color, w, h]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const x = c.getContext('2d');
      x.fillStyle = color;
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff';
      x.fillRect(w * 0.4, h * 0.2, w * 0.2, h * 0.5);
      return c.toDataURL('image/png').split(',')[1];
    },
    [color, w, h],
  );
  return Buffer.from(b64, 'base64');
}

/** Lädt ein Foto ohne Person und legt es als neue Pose `name` an (noch nicht gespeichert). */
async function addPhotoAsNewPose(page, name, color) {
  await page.setInputFiles('#file', { name: 'foto.png', mimeType: 'image/png', buffer: await syntheticPng(page, color) });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await expect(page.locator('#extraS')).toBeVisible();
  await page.locator('#extraRows [data-xi="0"]').fill(name);
  await page.locator('#extraRows [data-xadd="0"]').click();
  await expect(page.locator(`#poseRows [data-row="${name}"] .tile.sel`)).toHaveCount(1);
}

/** Speichert die aktuelle Auswahl und wartet auf die Vergleichsansicht. */
async function saveSelection(page, n = 1) {
  await page.locator('#saveSel').click();
  await expect(page.locator('#st')).toHaveText(`${n} Bild(er) gespeichert.`);
  await expect(page.locator('#v-cmp')).toBeVisible();
}

/** Prüft, ob die Canvas mehr als eine Farbe enthält (also tatsächlich gezeichnet wurde). */
async function canvasHasContent(page, sel) {
  return page.$eval(sel, (c) => {
    if (!c.width || !c.height) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const first = d.slice(0, 4).join();
    for (let i = 0; i < d.length; i += 4 * 97) if (d.slice(i, i + 4).join() !== first) return true;
    return false;
  });
}

/**
 * Ahmt nach, wie iOS/WebKit (und z. B. Brave) Videos behandeln: Ein Video-Element lädt und
 * spielt erst, nachdem es einmal während eines Tipps load() oder play() bekommen hat.
 * Für page.addInitScript.
 */
function simulateIosVideoGate() {
  const P = HTMLMediaElement.prototype;
  const src = Object.getOwnPropertyDescriptor(P, 'src');
  const allowed = new WeakSet();
  const pending = new WeakMap();
  // „Gerade getippt“: nur während eines echten Klicks/Tipps (page.evaluate zählt in
  // Playwright sonst auch als Nutzeraktion)
  let tapping = false;
  for (const type of ['click', 'touchend', 'pointerup', 'keydown'])
    window.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted) return;
        tapping = true;
        setTimeout(() => (tapping = false), 0);
      },
      true,
    );
  const allowIfTapped = (el) => {
    if (allowed.has(el) || !tapping) return;
    allowed.add(el);
    if (pending.has(el)) {
      src.set.call(el, pending.get(el));
      pending.delete(el);
    }
  };
  Object.defineProperty(P, 'src', {
    configurable: true,
    get() {
      return pending.has(this) ? pending.get(this) : src.get.call(this);
    },
    set(v) {
      if (allowed.has(this)) src.set.call(this, v);
      else pending.set(this, v);
    },
  });
  const { load, play } = P;
  P.load = function () {
    allowIfTapped(this);
    return load.call(this);
  };
  P.play = function () {
    allowIfTapped(this);
    if (!allowed.has(this)) return Promise.reject(new DOMException('Tippen nötig', 'NotAllowedError'));
    return play.call(this);
  };
}

/** Kamera öffnen und, falls Schritt 1 (Handy ausrichten) kommt, weiter zu Schritt 2 (Pose). */
async function openCameraToPose(page) {
  await page.locator('#camOpen').click();
  await expect(page.locator('#camS')).toBeVisible();
  if (await page.locator('#stage.align').count()) {
    await expect(page.locator('#camRecBtn')).toHaveAttribute('aria-label', 'Weiter zur Pose');
    await page.locator('#camRecBtn').click();
  }
  await expect(page.locator('#stage')).not.toHaveClass(/align/);
}

module.exports = { simulateIosVideoGate, test, expect, openApp, syntheticPng, addPhotoAsNewPose, saveSelection, canvasHasContent, openCameraToPose };
