// Installierbare App: Manifest, Offline-Start über den Service Worker, Teilen an die App.
const { test, expect, openApp, syntheticPng } = require('./fixtures.cjs');

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'Service Worker einmal prüfen reicht');
});

/** Wartet, bis der Service Worker meldet, dass App und Modell offline verfügbar sind. */
async function waitForOfflineReady(page) {
  await expect(page.locator('html')).toHaveAttribute('data-offline', 'ja', { timeout: 30_000 });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  expect(await page.evaluate(async () => !!(await caches.match(new URL('mp/pose_landmarker_full.task', location.href).href)))).toBe(true);
}

test('Manifest und Icons sind gültig', async ({ page }) => {
  await openApp(page);
  const href = await page.$eval('link[rel=manifest]', (l) => l.href);
  const res = await page.request.get(href);
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.display).toBe('standalone');
  expect(m.share_target.action).toBe('./teilen');
  for (const icon of m.icons) {
    const r = await page.request.get(new URL(icon.src, href).href);
    expect(r.ok(), icon.src).toBe(true);
  }
  expect(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
});

test('startet nach dem ersten Besuch auch ohne Netz, mit Posenerkennung', async ({ page, context }) => {
  await openApp(page);
  await waitForOfflineReady(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#st')).toHaveText('Bereit.', { timeout: 60_000 });
  // Und ein Foto lässt sich offline auswerten
  await page.setInputFiles('#file', { name: 'a.png', mimeType: 'image/png', buffer: await syntheticPng(page) });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await context.setOffline(false);
});

test('ein über das Teilen-Menü geschicktes Bild wird geöffnet', async ({ page }) => {
  await openApp(page);
  await waitForOfflineReady(page);
  const png = (await syntheticPng(page, '#775533')).toString('base64');
  // So schickt Android eine geteilte Datei: als Formular (POST) an die share_target-Adresse
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'geteilt.png', { type: 'image/png' }));
    const form = document.createElement('form');
    form.method = 'POST';
    form.enctype = 'multipart/form-data';
    form.action = 'teilen';
    const input = document.createElement('input');
    input.type = 'file';
    input.name = 'datei';
    input.files = dt.files;
    form.append(input);
    document.body.append(form);
    form.submit();
  }, png);
  await expect(page.locator('#st')).toHaveText('Foto geladen.', { timeout: 60_000 });
  expect(new URL(page.url()).search).toBe('');
  await expect(page.locator('#extraS')).toBeVisible();
});
