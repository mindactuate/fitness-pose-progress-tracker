// Ende-zu-Ende-Tests der App, ohne echte Person im Bild.
// Sie decken alle Abläufe ab: Laden, Foto übernehmen, Vergleichen, Editor,
// Posen verwalten, Sicherung, Speicherung über Neuladen, Aufnahme mit Kamera.
const path = require('path');
const { simulateIosVideoGate, test, expect, openApp, syntheticPng, addPhotoAsNewPose, saveSelection, canvasHasContent, openCameraToPose } = require('./fixtures.cjs');

test('lädt ohne Fehler, ohne fremde Dateien und mit eigenen Schriften', async ({ page }) => {
  await openApp(page);
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return Object.fromEntries([...document.fonts].map((f) => [f.family.replace(/"/g, ''), f.status]));
  });
  expect(fonts['Inter']).toBe('loaded');
  expect(fonts['Inter Tight']).toBe('loaded');
  // Stylesheets greifen (z. B. falscher MIME-Typ würde sie stillschweigend verwerfen)
  expect(await page.$eval('#v-add .card', (c) => getComputedStyle(c).borderRadius)).toBe('14px');
  // Navigation: oben normal im Fluss (Safari auf iOS 26 zeichnete sie festgeheftet manchmal nicht),
  // beim Weiterscrollen festgeheftet am oberen Rand
  expect(await page.$eval('nav', (n) => getComputedStyle(n).position)).toBe('relative');
  await page.evaluate(() => {
    document.body.style.minHeight = '300vh';
    scrollTo(0, document.querySelector('nav').offsetTop + 400);
  });
  await expect.poll(() => page.$eval('nav', (n) => getComputedStyle(n).position)).toBe('sticky');
  expect(await page.$eval('nav', (n) => Math.round(n.getBoundingClientRect().top))).toBe(0);
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => page.$eval('nav', (n) => getComputedStyle(n).position)).toBe('relative');
});

test('weist auf die Nutzungsstatistik von MediaPipe hin', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#telemetryNote')).toBeVisible();
  await expect(page.locator('#telemetryNote')).toContainText('Nutzungsstatistiken an Google');
  await page.locator('#telemetryNote [data-goto=privacy]').click();
  await expect(page.locator('#v-data')).toBeVisible();
  await expect(page.locator('#privacy')).toBeInViewport();
  await expect(page.locator('#privacy')).toContainText('odml.pa.googleapis.com');
  // Die Content-Security-Policy erlaubt genau diesen einen fremden Server
  const csp = await page.$eval('meta[http-equiv=Content-Security-Policy]', (m) => m.content);
  expect(/connect-src ([^;]*)/.exec(csp)[1].trim()).toBe("'self' https://odml.pa.googleapis.com");
});

test('Posenerkennung lädt das Modell beim ersten Bild', async ({ page }) => {
  const loaded = [];
  page.on('requestfinished', (r) => loaded.push(new URL(r.url()).pathname));
  await openApp(page);
  await page.setInputFiles('#file', { name: 'a.png', mimeType: 'image/png', buffer: await syntheticPng(page) });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  expect(loaded.some((p) => p.endsWith('/pose_landmarker_full.task'))).toBe(true);
});

test('Foto als neue Pose speichern, vergleichen, ausrichten und löschen', async ({ page }) => {
  await openApp(page);

  // Zwei Termine derselben neuen Pose anlegen
  await addPhotoAsNewPose(page, 'Testpose', '#557799');
  await page.locator('#date').fill('2026-01-10');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  // Die Pose existiert schon: Bild über die Extra-Zeile derselben Pose zuordnen
  await page.locator('#extraRows [data-xi="0"]').fill('Testpose');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2026-03-20');
  await saveSelection(page);

  // Vergleichen: Tab mit 2 Bildern, beide ausgewählt, Canvas gezeichnet
  await expect(page.locator('#poseTabs button.on')).toHaveText('Testpose (2)');
  await expect(page.locator('#strip .tile')).toHaveCount(2);
  await expect(page.locator('#strip .tile.sel')).toHaveCount(2);
  await expect.poll(() => canvasHasContent(page, '#out')).toBe(true);
  const sideW = await page.$eval('#out', (c) => c.width);

  for (const m of ['wipe', 'blend', 'time', 'side']) {
    await page.locator(`[data-m=${m}]`).click();
    await expect(page.locator(`[data-m=${m}]`)).toHaveClass(/on/);
    await expect.poll(() => canvasHasContent(page, '#out')).toBe(true);
  }
  await expect.poll(() => page.$eval('#out', (c) => c.width)).toBe(sideW);
  await expect(page.locator('#tx')).not.toBeEmpty();

  // Als PNG sichern: Download oder Bild zum Gedrückthalten
  const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await page.locator('#savePng').click();
  const d = await dl;
  if (d) expect(d.suggestedFilename()).toMatch(/\.png$/);
  else await expect(page.locator('#shot')).toBeVisible();

  // Editor: Feinkorrektur einstellen und zurücksetzen
  await page.locator('#openEd').click();
  await expect(page.locator('#edS')).toBeVisible();
  await expect.poll(() => canvasHasContent(page, '#ed')).toBe(true);
  await page.locator('#aS').fill('110');
  await expect(page.locator('#aSv')).toHaveText('110,0 %');
  await page.locator('#aReset').click();
  await expect(page.locator('#aSv')).toHaveText('100,0 %');
  await page.locator('#edDone').click();
  await expect(page.locator('#edS')).toBeHidden();

  // Ein Bild löschen
  await page.locator('#openEd').click();
  await page.locator('#edDel').click();
  await page.locator('#delYes').click();
  await expect(page.locator('#st')).toHaveText('Bild gelöscht.');
  await expect(page.locator('#poseTabs button.on')).toHaveText('Testpose (1)');
});

test('Posen verwalten, Sicherung speichern und in leerem Browser wiederherstellen', async ({ page, browser }, info) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Lat-Spread', '#336655');
  await saveSelection(page);

  await page.locator('[data-v=data]').click();
  await expect(page.locator('#storeTx')).toContainText('1 Bilder gespeichert');

  // Umbenennen
  const row = page.locator('#plist input[type=text]').nth(4);
  await expect(row).toHaveValue('Lat-Spread');
  await row.fill('Lat-Spread vorne');
  await row.dispatchEvent('change');
  await expect(page.locator('#plist input[type=text]').nth(4)).toHaveValue('Lat-Spread vorne');

  // Neue leere Pose hinzufügen
  await page.locator('#newPose').fill('Bauch');
  await page.locator('#addPose').click();
  await expect(page.locator('#plist input[type=text]')).toHaveCount(6);

  // Leere Pose löschen
  await page.locator('#plist [data-del="5"]').click();
  await page.locator('#plist [data-yes="5"]').click();
  await expect(page.locator('#plist input[type=text]')).toHaveCount(5);

  // Sicherung speichern
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#backup').click()]);
  expect(download.suggestedFilename()).toMatch(/^Pose-Progress-Sicherung-.*\.zip$/);
  const file = info.outputPath('backup.zip');
  await download.saveAs(file);
  // Gültiges ZIP mit sicherung.json und einem JPEG
  const zip = require('fs').readFileSync(file);
  expect(zip.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04');
  expect(zip.includes('sicherung.json')).toBe(true);
  expect(zip.includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);

  // In einem frischen Browser-Profil wiederherstellen
  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  await openApp(fresh);
  await fresh.setInputFiles('#restore', file);
  await expect(fresh.locator('#st')).toHaveText('1 Bilder aus der Sicherung geladen.');
  await fresh.locator('[data-v=cmp]').click();
  await expect(fresh.locator('#poseTabs button.on')).toHaveText('Lat-Spread vorne (1)');
  await expect.poll(() => canvasHasContent(fresh, '#out')).toBe(true);
  await ctx.close();
});

test('gespeicherte Bilder bleiben nach dem Neuladen erhalten', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Seite links', '#775533');
  await saveSelection(page);
  await page.reload();
  await expect(page.locator('#st')).toHaveText('Bereit.', { timeout: 60_000 });
  await page.locator('[data-v=cmp]').click();
  await expect(page.locator('#poseTabs button.on')).toHaveText('Seite links (1)');
});

test('Aufnahme in der App mit Kamera wird gescannt und gibt die Kamera frei', async ({ page }) => {
  await openApp(page);
  await openCameraToPose(page);
  await expect(page.locator('#camFit')).toBeVisible();
  await expect(page.locator('#camFit')).toHaveText('Keine Person erkannt');
  await page.locator('#camSetBtn').click();
  await page.locator('#camDelay [data-d="0"]').click();
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#camRec')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 90_000 });
  await expect(page.locator('#meta')).toContainText('Aufnahme-');
  await expect(page.locator('#camS')).toBeHidden();
  expect(await page.$eval('#cam', (v) => v.srcObject)).toBeNull();
  await expect(page.locator('#res')).toBeVisible();
  // Die Aufnahme lässt sich als Video sichern (am Rechner als Download)
  await expect(page.locator('#recSave')).toBeVisible();
  if (test.info().project.name === 'desktop') {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#recSave').click()]);
    expect(download.suggestedFilename()).toMatch(/^Aufnahme-\d{4}-\d\d-\d\d-\d{4}\.(mp4|webm)$/);
    await expect(page.locator('#st')).toContainText('gespeichert');
  }
  // Ein Video aus der Galerie bietet das nicht an
  await page.setInputFiles('#file', path.join(__dirname, 'media/testbild-25fps.mp4'));
  await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 60_000 });
  await expect(page.locator('#recSave')).toBeHidden();
});

test('auf dem Handy läuft keine Ansicht seitlich über', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'nur für die Handy-Ansicht');
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.setViewportSize({ width: 360, height: 740 }); // kleinste übliche Handybreite
  await openApp(page);
  await addPhotoAsNewPose(page, 'Eine Pose mit langem Namen', '#557799');
  expect(await overflow()).toBe(0);
  await saveSelection(page);
  await expect(page.locator('#v-cmp')).toBeVisible();
  for (const m of ['side', 'wipe', 'blend', 'time']) {
    await page.locator(`#modes [data-m=${m}]`).click();
    expect(await overflow(), `Vergleich: ${m}`).toBe(0);
  }
  await page.locator('#openEd').click();
  expect(await overflow(), 'Editor').toBe(0);
  await page.locator('[data-v=data]').click();
  expect(await overflow(), 'Posen & Daten').toBe(0);
  // Kamera: Vollbild, alles auf dem Bildschirm, nichts läuft über
  await page.locator('[data-v=add]').click();
  await page.locator('#camOpen').click();
  await expect(page.locator('#camS')).toBeVisible();
  await page.locator('#camSetBtn').click();
  expect(await overflow(), 'Kamera').toBe(0);
  for (const sel of ['#camClose', '#stage', '#camRecBtn', '#camSetBtn', '#camFlip', '#ghostSel', '#camDelay', '#camSound', '#camAlignOn']) {
    await expect(page.locator(sel), sel).toBeInViewport({ ratio: 1 });
  }
  await page.locator('#camClose').click();
  // Die drei Reiter bleiben in einer Zeile
  const tops = await page.$$eval('nav .seg button', (b) => b.map((x) => x.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
});

test('Bildrate kommt aus der Videodatei: ±1 Bild springt genau ein Bild weiter (25 fps)', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('#file', path.join(__dirname, 'media/testbild-25fps.mp4'));
  await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 60_000 });
  await page.locator('#poseRows [data-own]').first().click();
  await expect(page.locator('#fine')).toBeVisible();
  await page.$eval('#fineR', (r) => {
    r.value = 1;
    r.dispatchEvent(new Event('input'));
  });
  // Bild 25 beginnt bei 1,00 s; +1 Bild → Mitte von Bild 26 (1,06 s), dann 27 (1,10 s)
  await page.locator('[data-step="+f"]').click();
  await expect(page.locator('#fineT')).toHaveText('1,06 s');
  await page.locator('[data-step="+f"]').click();
  await expect(page.locator('#fineT')).toHaveText('1,10 s');
  await page.locator('[data-step="-f"]').click();
  await expect(page.locator('#fineT')).toHaveText('1,06 s');
});

test('Bild selbst wählen: Ziehen am Regler und Wischen auf dem Video spulen, ohne hängen zu bleiben', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('#file', path.join(__dirname, 'media/testbild-25fps.mp4'));
  await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 60_000 });
  await page.locator('#poseRows [data-own]').first().click();
  await expect(page.locator('#fine')).toBeVisible();
  const at = () => page.$eval('#vid', (v) => v.currentTime);
  // Viele Positionen schnell hintereinander, wie beim Ziehen: Am Ende steht das Video an der letzten
  await page.$eval('#fineR', (r) => {
    for (let i = 1; i <= 40; i++) {
      r.value = (i / 40) * 1.5;
      r.dispatchEvent(new Event('input'));
    }
  });
  await expect(page.locator('#fineT')).toHaveText('1,50 s');
  await expect.poll(at).toBeCloseTo(1.5, 2);
  expect(await page.$eval('#fineR', (r) => +r.value)).toBeCloseTo(1.5, 2);
  // Seitlich über das Video wischen: ganze Breite = 6 s (höchstens die Länge des Videos, hier 3 s),
  // also halbe Breite nach links = 1,5 s zurück
  await page.$eval('#fineR', (r) => {
    r.value = 2;
    r.dispatchEvent(new Event('input'));
  });
  await expect.poll(at).toBeCloseTo(2, 2);
  const box = await page.locator('#vslot').boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.75, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, y, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('#fineT')).toHaveText('0,50 s');
  await expect.poll(at).toBeCloseTo(0.5, 2);
  // Das gewählte Bild ist das, an dem das Video steht
  await page.locator('#fineTake').click();
  await expect(page.locator('#poseRows .tile.sel span').first()).toContainText('0,50 s');
  // „Nicht speichern“ schaltet die Pose ab und wieder an
  const row = page.locator('#poseRows .prow2:has(.tile)');
  await expect(page.locator('#saveSel')).toHaveText('Auswahl speichern (1 Pose)');
  await row.locator('[data-none]').click();
  await expect(row.locator('.badge')).toHaveText('Wird nicht gespeichert');
  await expect(row.locator('[data-none]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#saveSel')).toHaveText('Auswahl speichern');
  await row.locator('[data-none]').click();
  await expect(row.locator('.tile.sel')).toHaveCount(1);
  await expect(page.locator('#saveSel')).toHaveText('Auswahl speichern (1 Pose)');
  // Posen ohne Vorschlag: eine Zeile mit „Im Video suchen“
  await expect(page.locator('#poseRows .prow2.empty [data-own]').first()).toHaveText('Im Video suchen');
});

test('Spulen wie in Safari: currentTime meldet die Bildzeit, trotzdem kein endloses Springen', async ({ page }) => {
  // Safari meldet nach einem Sprung die Zeit des angezeigten Bildes (hier auf 1/25 s abgerundet),
  // nicht den gesetzten Wert. Früher sprang das Spulen dann endlos an dieselbe Stelle (iPhone: kein Bild).
  await page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      get() { return Math.floor(d.get.call(this) * 25) / 25; },
      set(v) { d.set.call(this, v); },
    });
  });
  await openApp(page);
  await page.setInputFiles('#file', path.join(__dirname, 'media/testbild-25fps.mp4'));
  await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 60_000 });
  await page.locator('#poseRows [data-own]').first().click();
  await expect(page.locator('#fine')).toBeVisible();
  await page.evaluate(() => {
    window.__seeks = 0;
    document.getElementById('vid').addEventListener('seeking', () => window.__seeks++);
  });
  const at = () => page.$eval('#vid', (v) => v.currentTime);
  await page.$eval('#fineR', (r) => {
    for (let i = 1; i <= 40; i++) {
      r.value = (i / 40) * 1.37;
      r.dispatchEvent(new Event('input'));
    }
  });
  await expect.poll(at).toBeCloseTo(1.36, 2); // Bild 34 beginnt bei 1,36 s
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.__seeks)).toBeLessThan(40);
  await expect(page.locator('#fineT')).toHaveText('1,36 s');
  // Wischen: halbe Breite nach rechts = 1,5 s weiter
  const box = await page.locator('#vslot').boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.25, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(at).toBeCloseTo(2.84, 2); // 1,36 + 1,5 = 2,86 → Bild ab 2,84 s
  // kommt zur Ruhe: unter Last darf noch der letzte Sprung nachkommen, danach springt es nicht weiter
  // (die alte Endlosschleife käme nie zur Ruhe)
  const quiet = async () => {
    const n = await page.evaluate(() => window.__seeks);
    await page.waitForTimeout(1000);
    return (await page.evaluate(() => window.__seeks)) === n;
  };
  await expect.poll(quiet, { timeout: 10_000 }).toBe(true);
  await expect.poll(at).toBeCloseTo(2.84, 2);
});

test('Kamera: Vollbild, Einstellungen klappen auf und bleiben gespeichert, Esc schließt', async ({ page }) => {
  await openApp(page);
  await page.locator('#camOpen').click();
  await expect(page.locator('#camS')).toBeVisible();
  // Die Seite darunter scrollt nicht mit
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
  // Das Kamerabild füllt den Platz zwischen den Leisten (Breite oder Höhe)
  const [stage, box] = await Promise.all([page.locator('#stage').boundingBox(), page.locator('#stagebox').boundingBox()]);
  expect(Math.max(stage.width / box.width, stage.height / box.height)).toBeGreaterThan(0.98);
  await expect(page.locator('#camSet')).toBeHidden();
  await page.locator('#camSetBtn').click();
  await expect(page.locator('#camSetBtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#camDelay [data-d="10"]')).toHaveClass(/on/);
  await page.locator('#camDelay [data-d="5"]').click();
  await page.locator('#camSound').uncheck();
  // Esc schließt erst die Einstellungen, dann die Kamera
  await page.keyboard.press('Escape');
  await expect(page.locator('#camSet')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#camS')).toBeHidden();
  expect(await page.$eval('#cam', (v) => v.srcObject)).toBeNull();
  // Nach dem Neuladen sind die Einstellungen noch da
  await page.reload();
  await expect(page.locator('#st')).toHaveText('Bereit.', { timeout: 60_000 });
  await openCameraToPose(page);
  await page.locator('#camSetBtn').click();
  await expect(page.locator('#camDelay [data-d="5"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#camSound')).not.toBeChecked();
  // Selbstauslöser: Auslöser wird zu „Abbrechen“, Einstellungen zu
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#camSet')).toBeHidden();
  await expect(page.locator('#camRecBtn')).toHaveAttribute('aria-label', 'Abbrechen');
  await expect(page.locator('#camCount')).toBeVisible();
  await expect(page.locator('#camSetBtn')).toBeDisabled();
  await page.keyboard.press('Escape'); // läuft der Selbstauslöser, bleibt die Kamera offen
  await expect(page.locator('#camS')).toBeVisible();
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#camCount')).toBeHidden();
  await expect(page.locator('#camRecBtn')).toHaveAttribute('aria-label', 'Aufnahme starten');
  await page.locator('#camClose').click();
});

test('Aufnahme Schritt 1: Handy ausrichten mit Wasserwaage und Kanten, dann Schritt 2', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Vorne', '#557799');
  await saveSelection(page);
  // Bei der letzten Aufnahme stand das Handy 2° nach hinten geneigt und gerade
  await page.evaluate(async () => {
    const store = await import(new URL('js/store.js', location.href).href);
    await store.putEntry({ ...store.state.entries[0], cam: { pitch: 2, roll: 0 } });
    await store.reload();
  });
  await page.locator('[data-v=add]').click();
  await page.locator('#camOpen').click();
  await expect(page.locator('#stage')).toHaveClass(/align/);
  await expect(page.locator('#camRecBtn')).toHaveAttribute('aria-label', 'Weiter zur Pose');
  await expect(page.locator('#camAlign')).toHaveClass(/off/);
  // Kanten des letzten Bildes statt Vorlage
  await expect(page.locator('#camEdges')).toBeVisible();
  expect(await page.$eval('#camEdges', (i) => i.src.startsWith('data:image/png'))).toBe(true);
  await expect(page.locator('#ghost')).toBeHidden();
  // Ohne Lagesensoren: nur die Kanten
  await expect(page.locator('#camFit')).toHaveText('Schritt 1: Handy so stellen, dass die blauen Linien die Kanten im Bild decken');
  await expect(page.locator('#camLevel')).toBeHidden();

  // Lagesensoren: Richtung „oben“ im Gerät → beta/gamma wie vom Browser
  const orient = (x, y, z) =>
    page.evaluate(([x, y, z]) => {
      const n = Math.hypot(x, y, z);
      [x, y, z] = [x / n, y / n, z / n];
      const beta = (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;
      const gamma = (Math.atan2(-x, z) * 180) / Math.PI;
      for (let i = 0; i < 30; i++) dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
    }, [x, y, z]);
  const rad = Math.PI / 180;
  // senkrecht: 2° weniger nach hinten als beim letzten Mal
  await orient(0, 1, 0.0001);
  await expect(page.locator('#camFit')).toHaveText('Schritt 1: oben 2,0° von dir weg kippen');
  await expect(page.locator('#camLevel')).toBeVisible();
  await expect(page.locator('#camLevel')).not.toHaveClass(/ok/);
  // 2° nach hinten, aber 3° im Uhrzeigersinn gedreht (Oberkante nach rechts)
  await orient(-Math.sin(3 * rad), Math.cos(3 * rad), Math.tan(2 * rad));
  await expect(page.locator('#camFit')).toHaveText('Schritt 1: oben 3,0° nach links drehen');
  // Die Linie dreht sich mit, damit sie waagerecht bleibt wie der echte Horizont
  expect(await page.$eval('#camLevel i', (i) => i.style.transform)).toBe('rotate(-3deg)');
  // wie beim letzten Mal: grün
  await orient(0, Math.cos(2 * rad), Math.sin(2 * rad));
  await expect(page.locator('#camFit')).toHaveText('✓ Lage wie beim letzten Mal · dann die blauen Linien an die Kanten bringen');
  await expect(page.locator('#camFit')).toHaveClass(/ok/);
  await expect(page.locator('#camLevel')).toHaveClass(/ok/);

  // Weiter zu Schritt 2: Vorlage statt Kanten; zurück über den Knopf oben rechts
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#stage')).not.toHaveClass(/align/);
  await expect(page.locator('#ghost')).toBeVisible();
  await expect(page.locator('#camEdges')).toBeHidden();
  await expect(page.locator('#camRecBtn')).toHaveAttribute('aria-label', 'Aufnahme starten');
  await expect(page.locator('#camFit')).toHaveText('Keine Person erkannt');
  await expect(page.locator('#camAlign')).not.toHaveClass(/off/);
  await page.locator('#camAlign').click();
  await expect(page.locator('#stage')).toHaveClass(/align/);
  await page.locator('#camRecBtn').click();

  // Die Lage beim Start der Aufnahme wird mitgenommen (und mit den Bildern gespeichert)
  await page.locator('#camSetBtn').click();
  await page.locator('#camDelay [data-d="0"]').click();
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#camRec')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.locator('#camRecBtn').click();
  await expect(page.locator('#st')).toHaveText(/Fertig|Prüfe|keine/i, { timeout: 90_000 });
  const tilt = await page.evaluate(async () => (await import(new URL('js/session.js', location.href).href)).session.tilt);
  expect(tilt.pitch).toBeCloseTo(2, 1);
  expect(tilt.roll).toBeCloseTo(0, 1);

  // Schritt 1 lässt sich abschalten
  await page.locator('#camOpen').click();
  await page.locator('#camRecBtn').click();
  await page.locator('#camSetBtn').click();
  await page.locator('#camAlignOn').uncheck();
  await page.locator('#camClose').click();
  await page.locator('#camOpen').click();
  await expect(page.locator('#stage')).not.toHaveClass(/align/);
  await expect(page.locator('#camRecBtn')).toHaveAttribute('aria-label', 'Aufnahme starten');
  await page.locator('#camClose').click();
});

test('Aufnahme: Vorlage folgt der Pose und meldet Treffer und Halten', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async () => {
    const { createPoseTracker } = await import(new URL('js/camera.js', location.href).href);
    const t = createPoseTracker();
    let current = 'A';
    const step = (dists, now, auto = true) => {
      const res = t.update({ dists: new Map(Object.entries(dists)), auto, current, now });
      current = res.pose;
      return { pose: res.pose, match: res.match, held: res.held, events: res.events };
    };
    return [
      step({ A: 0.7, B: 0.3 }, 0), // B ist näher, aber erst einmal: noch kein Wechsel
      step({ A: 0.7, B: 0.3 }, 0.4), // zweimal hintereinander: Wechsel zu B, und gleich getroffen
      step({ A: 0.7, B: 0.45 }, 1), // knapp darüber: bleibt getroffen (kein Flackern)
      step({ A: 0.7, B: 0.3 }, 3.5), // 3 s getroffen: gehalten
      step({ A: 0.7, B: 0.3 }, 4), // „gehalten“ nur einmal melden
      step({ A: 0.7, B: 0.55 }, 4.4), // weg von der Pose
      step({ A: 0.8, B: 0.9 }, 5), // nichts passt: Vorlage bleibt
      step({ A: 0.3, B: 0.9 }, 6, false), // von Hand gewählt: kein Wechsel zu A
      step({}, 7), // keine Person
    ];
  });
  expect(r[0]).toEqual({ pose: 'A', match: false, held: false, events: [] });
  expect(r[1]).toEqual({ pose: 'B', match: true, held: false, events: ['switch', 'match'] });
  expect(r[2]).toEqual({ pose: 'B', match: true, held: false, events: [] });
  expect(r[3]).toEqual({ pose: 'B', match: true, held: true, events: ['held'] });
  expect(r[4]).toEqual({ pose: 'B', match: true, held: true, events: [] });
  expect(r[5]).toEqual({ pose: 'B', match: false, held: false, events: ['lost'] });
  expect(r[6].pose).toBe('B');
  expect(r[7]).toEqual({ pose: 'B', match: false, held: false, events: [] });
  expect(r[8]).toEqual({ pose: 'B', match: false, held: false, events: [] });
});

test('Aufnahme: Vorlage steht auf „automatisch“, sobald es Bilder mit erkannter Haltung gibt', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Vorne', '#557799');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  // Synthetisches Bild ohne Person: kein Fingerabdruck, also nichts zuzuordnen, die Pose steht zur Wahl
  await openCameraToPose(page);
  await expect(page.locator('#ghost')).toBeVisible();
  expect(await page.$$eval('#ghostSel option', (o) => o.map((x) => x.value))).toEqual(['', 'Vorne']);
  await expect(page.locator('#ghostSel')).toHaveValue('Vorne');
  await page.locator('#camClose').click();
  // Mit Fingerabdruck (wie bei einem echten Bild) steht die Vorlage auf „automatisch“
  await page.evaluate(async () => {
    const store = await import(new URL('js/store.js', location.href).href);
    const e = store.state.entries[0];
    await store.putEntry({ ...e, desc: Array(23).fill(0.1) });
    await store.reload();
  });
  await openCameraToPose(page);
  await expect(page.locator('#ghostSel')).toHaveValue('*');
  await expect(page.locator('#ghost')).toBeVisible();
  await expect(page.locator('#camSound')).toBeChecked();
  // Keine Person vor der Kamera: kein Treffer-Schild, kein grüner Rahmen
  await expect(page.locator('#camFit')).toHaveText('Keine Person erkannt');
  await expect(page.locator('#camPose')).toBeHidden();
  await expect(page.locator('#stage')).not.toHaveClass(/match/);
  await page.locator('#camClose').click();
});

test('Pose umbenennen, während Vorschläge offen sind: die Auswahl zieht mit', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Alt', '#557799');
  await page.locator('[data-v=data]').click();
  const input = page.locator('#plist input[value="Alt"]');
  await input.fill('Neu');
  await input.dispatchEvent('change');
  await expect(page.locator('#plist input[value="Neu"]')).toHaveCount(1);
  await page.locator('[data-v=add]').click();
  await expect(page.locator('#poseRows [data-row="Neu"] .tile.sel')).toHaveCount(1);
  await expect(page.locator('#poseRows [data-row="Alt"]')).toHaveCount(0);
  await saveSelection(page);
  await expect(page.locator('#poseTabs button.on')).toHaveText('Neu (1)');
});

test('ältere Sicherung (JSON mit Data-URLs) lässt sich weiterhin laden', async ({ page }) => {
  await openApp(page);
  const png = (await syntheticPng(page, '#446688')).toString('base64');
  const legacy = {
    app: 'koerper-verlauf',
    version: 1,
    poses: ['Vorne locker', 'Alt-Pose'],
    entries: [{ id: 'alt1', pose: 'Alt-Pose', date: '2025-05-01', created: 1, W: 360, H: 640,
      pts: { nose: [180, 128], ls: [130, 218], rs: [230, 218], lh: [144, 397], rh: [216, 397], navel: [180, 346] },
      desc: null, adj: { s: 1, dx: 0, dy: 0, r: 0 }, img: 'data:image/png;base64,' + png }],
  };
  await page.locator('[data-v=data]').click();
  await page.setInputFiles('#restore', { name: 'alt.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
  await expect(page.locator('#st')).toHaveText('1 Bilder aus der Sicherung geladen.');
  await page.locator('[data-v=cmp]').click();
  await page.locator('#poseTabs button', { hasText: 'Alt-Pose' }).click();
  await expect(page.locator('#poseTabs button.on')).toHaveText('Alt-Pose (1)');
  await expect.poll(() => canvasHasContent(page, '#out')).toBe(true);
});

test.describe('Videos auf iOS (Laden erst nach einem Tipp)', () => {
  const clip = path.join(__dirname, 'media/testbild-25fps.mp4');

  test('ohne vorherigen Tipp erscheint „Video laden“ und startet die Auswertung', async ({ page }) => {
    await page.addInitScript(simulateIosVideoGate);
    await openApp(page);
    // Datei ohne jede Nutzeraktion übergeben (setInputFiles zählt im Browser als Aktion)
    const b64 = require('fs').readFileSync(clip).toString('base64');
    await page.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'clip.mp4', { type: 'video/mp4' }));
      const input = document.getElementById('file');
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
    }, b64);
    await expect(page.locator('#scanUnblock')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#st')).toHaveText('Tippe auf „Video laden“, um die Auswertung zu starten.');
    await page.locator('#scanUnblock').click();
    await expect(page.locator('#scanUnblock')).toBeHidden();
    await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 60_000 });
  });

  test('ein Tipp vorher schaltet das Video frei, es geht ohne Zwischenschritt los', async ({ page }) => {
    await page.addInitScript(simulateIosVideoGate);
    await openApp(page);
    await page.locator('h1').click(); // wie der Tipp auf „Progress-Video wählen“
    let shown = false;
    await page.exposeFunction('unblockShown', () => (shown = true));
    await page.evaluate(() => {
      new MutationObserver(() => !document.getElementById('scanUnblock').hidden && window.unblockShown()).observe(
        document.getElementById('scanUnblock'),
        { attributes: true },
      );
    });
    await page.setInputFiles('#file', clip);
    await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 60_000 });
    expect(shown).toBe(false);
  });
});

// Punkte aus echten Vergleichen (abgelesen aus Bildschirmfotos, je Paar: älteres Bild, Referenz).
// Bei Rücken und „Most Muscular“ lag die erkannte Hüfte falsch (zu tief bzw. auf den Fäusten),
// bei der Pose mit verschränkten Händen war sie brauchbar.
const REAL_PAIRS = {
  ruecken: [
    { nose: [360, 935], ls: [330, 1031], rs: [575, 1020], lh: [445, 1446], rh: [488, 1441], navel: [460, 1285] },
    { nose: [473, 824], ls: [377, 944], rs: [612, 935], lh: [481, 1294], rh: [533, 1320], navel: [502, 1167] },
  ],
  mostMuscular: [
    { nose: [468, 991], ls: [278, 1100], rs: [633, 1096], lh: [380, 1448], rh: [540, 1441], navel: [443, 1342] },
    { nose: [457, 1023], ls: [307, 1087], rs: [620, 1083], lh: [402, 1310], rh: [532, 1311], navel: [457, 1267] },
  ],
  haendeVorDemBauch: [
    { nose: [433, 853], ls: [310, 1053], rs: [548, 1040], lh: [389, 1443], rh: [493, 1443], navel: [437, 1293] },
    { nose: [478, 826], ls: [389, 983], rs: [580, 976], lh: [430, 1301], rh: [516, 1301], navel: [477, 1177] },
  ],
};

test('Ausrichtung: Hüfte zählt nur, wenn sie zu den Schultern passt', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async (pairs) => {
    const { choosePoints, KEYS } = await import(new URL('js/align.js', location.href).href);
    // Für die Hüft-Fälle: Schultern und Hüfte gewählt (nur diese)
    for (const K of KEYS) K.on = ['ls', 'rs', 'lh', 'rh'].includes(K.k);
    const run = (a, b, extraA = {}, extraB = {}) => {
      const { keys, dropped } = choosePoints({ pts: a, ...extraA }, { pts: b, ...extraB }, false);
      return { keys, dropped: dropped.map((d) => `${d.k}:${d.why}`) };
    };
    const [ha, hb] = pairs.haendeVorDemBauch;
    const out = {
      ruecken: run(...pairs.ruecken),
      mostMuscular: run(...pairs.mostMuscular),
      haende: run(ha, hb),
      verdeckt: run(ha, hb, { pv: { lh: 0.3, rh: 0.9 } }),
      selbstGesetzt: run(ha, hb, { pv: { lh: 0.3, rh: 0.9 }, moved: { lh: true } }),
    };
    return out;
  }, REAL_PAIRS);
  expect(r.ruecken).toEqual({ keys: ['ls', 'rs'], dropped: ['lh:passt nicht'] });
  expect(r.mostMuscular).toEqual({ keys: ['ls', 'rs'], dropped: ['lh:passt nicht'] });
  expect(r.haende).toEqual({ keys: ['ls', 'rs', 'lh', 'rh'], dropped: [] });
  expect(r.verdeckt.dropped).toEqual(['lh:verdeckt']);
  expect(r.selbstGesetzt.keys).toContain('lh');
});

test('Ausrichtung: Haut-Anker haben Vorrang, Schultern springen ein, Seiten werden geordnet', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async (pairs) => {
    const { choosePoints, matrixOf, frameOf } = await import(new URL('js/align.js', location.href).href);
    const [a, b] = pairs.haendeVorDemBauch;
    const shift = (P, dx, dy, f = 1) => Object.fromEntries(Object.entries(P).map(([k, [x, y]]) => [k, [x * f + dx, y * f + dy]]));
    const front = (P) => ({ ...P, nl: [P.ls[0] + 60, P.ls[1] + 120], nr: [P.rs[0] - 60, P.rs[1] + 120] });
    const run = (e, ref) => {
      const { keys, anchor, dropped } = choosePoints(e, ref, false);
      return { keys, anchor, dropped: dropped.map((d) => `${d.k}:${d.why}`) };
    };
    const ref = { pts: front(b) };
    const e = { pts: shift(front(b), 40, -30, 1.1) };
    const back = (P, extra = {}) => ({ pose: 'Rücken', pts: { ...P, m1: [P.ls[0] + 90, P.ls[1] + 80], m2: [P.rs[0] - 40, P.lh[1] - 40] }, moved: { m1: true, m2: true }, ...extra });
    const swapped = { pts: { ...e.pts, ls: e.pts.rs, rs: e.pts.ls } };
    const m = matrixOf({ pts: { ...swapped.pts } }, { pts: b }, frameOf({ pts: b }), true).F;
    return {
      vorne: run(e, ref),
      brustwarzenNichtGefunden: run({ ...e, pv: { nl: 0, nr: 0 } }, ref),
      ohneBauchnabelFund: run({ ...e, pv: { navel: 0 } }, ref),
      ruecken: run(back(a), back(b)),
      merkpunkteUnbestaetigt: run(back(a, { moved: { m1: true }, pv: { m2: 0 } }), back(b)),
      rueckenOhneMerkpunkte: run({ pose: 'Rücken', pts: a }, { pose: 'Rücken', pts: b }),
      schulternFalsch: run({ pose: 'Rücken', pts: { ...a, ls: [430, 1050], rs: [445, 1060] } }, { pose: 'Rücken', pts: b }),
      vertauscht: { s: m.s, deg: (m.th * 180) / Math.PI },
    };
  }, REAL_PAIRS);
  expect(r.vorne).toEqual({ keys: ['nl', 'nr', 'navel'], anchor: 'Haut', dropped: [] });
  expect(r.brustwarzenNichtGefunden.anchor).toBe('Schultern');
  expect(r.brustwarzenNichtGefunden.dropped).toContain('nl:verdeckt');
  expect(r.ohneBauchnabelFund).toEqual({ keys: ['nl', 'nr'], anchor: 'Haut', dropped: ['navel:verdeckt'] });
  expect(r.ruecken).toEqual({ keys: ['m1', 'm2'], anchor: 'Haut', dropped: [] });
  expect(r.merkpunkteUnbestaetigt.anchor).toBe('Schultern');
  expect(r.merkpunkteUnbestaetigt.dropped).toEqual(['m1:verdeckt']);
  expect(r.rueckenOhneMerkpunkte).toEqual({ keys: ['ls', 'rs'], anchor: 'Schultern', dropped: [] });
  expect(r.schulternFalsch.dropped).toEqual(['ls:unplausibel']);
  // Vertauschte Schultern: kein gespiegeltes, kein auf dem Kopf stehendes Bild
  expect(r.vertauscht.s).toBeGreaterThan(0.5);
  expect(Math.abs(r.vertauscht.deg)).toBeLessThan(10);
});

test('Brustwarzen und Bauchnabel werden im Bild gefunden', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async () => {
    const { findChestPoints } = await import(new URL('js/skin.js', location.href).href);
    // Hautfarbener Rumpf mit zwei rötlich-dunklen Warzenhöfen und einem dunklen Nabel
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 1600;
    const x = c.getContext('2d');
    x.fillStyle = '#7a8a99';
    x.fillRect(0, 0, 1000, 1600);
    x.fillStyle = '#e8c4a8';
    x.fillRect(250, 350, 500, 1000);
    const spot = (cx, cy, r, col) => {
      x.fillStyle = col;
      x.beginPath();
      x.arc(cx, cy, r, 0, 7);
      x.fill();
    };
    spot(380, 520, 14, '#b06a6a');
    spot(630, 520, 14, '#b06a6a');
    spot(505, 900, 8, '#5a3a30');
    const pts = { ls: [310, 400], rs: [700, 400] };
    const found = findChestPoints(c, pts);
    const empty = document.createElement('canvas');
    empty.width = 1000;
    empty.height = 1600;
    const y = empty.getContext('2d');
    y.fillStyle = '#e8c4a8';
    y.fillRect(0, 0, 1000, 1600);
    return { found, empty: findChestPoints(empty, pts).pv };
  });
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  expect(r.found.pv).toEqual({ nl: 1, nr: 1, navel: 1 });
  expect(near(r.found.pts.nl, [380, 520])).toBeLessThan(6);
  expect(near(r.found.pts.nr, [630, 520])).toBeLessThan(6);
  expect(near(r.found.pts.navel, [505, 900])).toBeLessThan(6);
  expect(r.empty).toEqual({ nl: 0, nr: 0, navel: 0 });
});

test('Vergleich und Editor zeigen, welche Punkte nicht zählen; Rücken heißt Nacken statt Kopf', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Rücken 2', '#557799');
  await page.locator('#date').fill('2025-12-08');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await page.locator('#extraRows [data-xi="0"]').fill('Rücken 2');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2025-12-14');
  await saveSelection(page);

  // Punkte aus dem echten Rückenvergleich einsetzen (auf die Bildgröße verkleinert)
  await page.evaluate(async (pair) => {
    const store = await import(new URL('js/store.js', location.href).href);
    const list = store.state.entries.filter((e) => e.pose === 'Rücken 2').sort((a, b) => a.date.localeCompare(b.date));
    list.forEach((e, i) => {
      e.pts = Object.fromEntries(Object.entries(pair[i]).map(([k, [x, y]]) => [k, [x / 4, y / 4 - 150]]));
    });
    for (const e of list) await store.putEntry(e);
    await store.reload();
  }, REAL_PAIRS.ruecken);

  // „Ausrichten nach“ gibt es nur im Editor
  await expect(page.locator('#use')).toBeHidden();
  await page.locator('#openEd').click();
  await expect(page.locator('#use')).toBeVisible();
  await page.locator('#use [data-k=lh]').check();
  await expect(page.locator('#warn')).toContainText('Hüfte passt nicht zu den Schultern, nicht benutzt');
  await expect(page.locator('#tx')).toContainText('ausgerichtet über Schultern.');
  await expect(page.locator('#use')).toContainText('Nacken');
  await expect(page.locator('#use')).toContainText('Merkpunkte');
  await expect(page.locator('#use')).not.toContainText('Brustwarzen');
  await expect(page.locator('#warn')).toContainText('genauer wird es mit zwei Merkpunkten');
  await expect(page.locator('#edWhy')).toBeVisible();
  await expect(page.locator('#edWhy')).toContainText('Hüfte passt nicht zu den Schultern');
  await expect(page.locator('#edHint')).toContainText('Grün: Hüfte');
  await expect(page.locator('#edHint')).not.toContainText('Rot:'); // nicht gewählte Punkte erscheinen nicht
  await page.locator('#use [data-k=nose]').check();
  await expect(page.locator('#edHint')).toContainText('Rot: Nacken, auf den vorstehenden Halswirbel');

  // Der Nackenpunkt liegt in diesem Paar (alte Erkennung, Nase geraten) ebenfalls daneben
  await expect(page.locator('#edWhy')).toContainText('Nacken passt nicht zu den Schultern');
  // Hüfte und Nacken nicht mehr gewählt: kein Hinweis mehr
  await page.locator('#use [data-k=nose]').uncheck();
  await page.locator('#use [data-k=lh]').uncheck();
  await expect(page.locator('#warn')).not.toContainText('Hüfte');
  await expect(page.locator('#edWhy')).toBeHidden();
});

test('Punkte im Editor verschieben ändert den Bildausschnitt nicht', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Vorne 2', '#557799');
  await page.locator('#date').fill('2025-12-08');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await page.locator('#extraRows [data-xi="0"]').fill('Vorne 2');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2025-12-14');
  await saveSelection(page);

  const frame = () =>
    page.evaluate(async () => {
      const store = await import(new URL('js/store.js', location.href).href);
      const align = await import(new URL('js/align.js', location.href).href);
      const ref = store.state.entries.filter((e) => e.pose === 'Vorne 2').sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      return { T: align.frameOf(ref).T, lh: ref.pts.lh, ls: ref.pts.ls, W: ref.W, moved: ref.moved || null };
    });
  // Referenz im Editor öffnen, Hüftpunkte zeigen und die linke Hüfte auf Brusthöhe ziehen (wie „Hüfte auf die Brustwarzen“)
  await page.locator('#openEd').click();
  await page.locator('#use [data-k=lh]').check();
  const before = await frame();
  await page.locator('#edSel').selectOption({ index: 1 });
  await expect.poll(() => canvasHasContent(page, '#ed')).toBe(true);
  // Hüfte in die Mitte des Fensters scrollen (der Editor kann höher sein als das Fenster)
  let box = await page.locator('#ed').boundingBox();
  await page.evaluate((y) => window.scrollBy(0, y - innerHeight / 2), box.y + before.lh[1] * (box.width / before.W));
  box = await page.locator('#ed').boundingBox();
  const sc = box.width / before.W;
  const from = [box.x + before.lh[0] * sc, box.y + before.lh[1] * sc];
  const toY = box.y + (before.ls[1] + (before.lh[1] - before.ls[1]) * 0.3) * sc;
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0], (from[1] + toY) / 2, { steps: 4 });
  await page.mouse.move(from[0], toY, { steps: 4 });
  await page.mouse.up();

  await expect.poll(async () => (await frame()).moved).toEqual({ lh: true });
  const after = await frame();
  expect(after.lh[1]).toBeLessThan(before.lh[1] - 10);
  expect(after.T).toBeCloseTo(before.T, 5);

  // Punkte zurücksetzen: selbst gesetzte Punkte und gemerkter Ausschnitt fallen weg
  await page.locator('#edResetPts').click();
  await expect(page.locator('#st')).toContainText('Punkte zurückgesetzt');
  const reset = await frame();
  expect(reset.moved).toBeNull();
  expect(reset.lh).toEqual(before.lh);
  expect(reset.T).toBeCloseTo(before.T, 5);
});

test('rote Hilfslinien nur an den Punkten, nach denen ausgerichtet wird', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Vorne 3', '#557799');
  await page.locator('#date').fill('2025-12-08');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await page.locator('#extraRows [data-xi="0"]').fill('Vorne 3');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2025-12-14');
  await saveSelection(page);
  // Testbild ohne Person: Schultern und geschätzter Bauchnabel
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'ls navel');
  await page.locator('#openEd').click();
  await page.locator('#use [data-k=navel]').uncheck();
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'ls');
  await page.locator('#use [data-k=navel]').check();

  // Brustwarzen und Bauchnabel in beiden Bildern: Linien dort, nicht mehr an den Schultern
  await page.evaluate(async () => {
    const store = await import(new URL('js/store.js', location.href).href);
    for (const e of store.state.entries.filter((x) => x.pose === 'Vorne 3')) {
      const [l, r] = [e.pts.ls, e.pts.rs];
      e.pts = { ...e.pts, nl: [l[0] + 20, l[1] + 40], nr: [r[0] - 20, r[1] + 40], navel: [(l[0] + r[0]) / 2, l[1] + 140] };
      e.pv = { nl: 1, nr: 1, navel: 1 };
      await store.putEntry(e);
    }
    await store.reload();
  });
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'nl navel');
  await page.locator('#use [data-k=navel]').uncheck();
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'nl');
  await page.locator('#lines').uncheck();
  await expect(page.locator('#out')).toHaveAttribute('data-lines', '');
});

test('synchroner Zoom: Doppelklick vergrößert alle Bilder, ziehen verschiebt, „Ganzes Bild“ setzt zurück', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Vorne Z', '#557799');
  await page.locator('#date').fill('2025-12-08');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await page.locator('#extraRows [data-xi="0"]').fill('Vorne Z');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2025-12-14');
  await saveSelection(page);

  const out = page.locator('#out');
  await expect(out).toHaveAttribute('data-zoom', '1.00');
  await expect(page.locator('#zoomReset')).toBeHidden();
  const before = await out.getAttribute('data-center');
  await out.scrollIntoViewIfNeeded();
  const box = await out.boundingBox();
  // Doppelklick auf eine Stelle im linken Bild: diese Stelle wird zur Bildmitte hin vergrößert
  await out.dblclick({ position: { x: box.width * 0.2, y: box.height * 0.3 } });
  await expect(out).toHaveAttribute('data-zoom', '2.50');
  await expect(page.locator('#zoomReset')).toBeVisible();
  const zoomed = await out.getAttribute('data-center');
  expect(zoomed).not.toBe(before);

  // Ziehen verschiebt den Ausschnitt (in allen Bildern zugleich, ein gemeinsamer Bezugsrahmen)
  const nb = await out.boundingBox(); // Playwright scrollt beim Doppelklick, Lage neu messen
  const cx = nb.x + nb.width * 0.5, cy = nb.y + nb.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 30, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => out.getAttribute('data-center')).not.toBe(zoomed);
  const [x1, y1] = zoomed.split(',').map(Number);
  const [x2, y2] = (await out.getAttribute('data-center')).split(',').map(Number);
  expect(x2).toBeLessThan(x1); // nach rechts ziehen zeigt mehr von links
  expect(y2).toBeLessThan(y1);
  await expect(out).toHaveAttribute('data-zoom', '2.50');

  await page.locator('#zoomReset').click();
  await expect(out).toHaveAttribute('data-zoom', '1.00');
  await expect(out).toHaveAttribute('data-center', before);
  await expect(page.locator('#zoomReset')).toBeHidden();

  // Noch einmal vergrößern, dann setzt ein zweiter Doppelklick zurück
  await out.dblclick({ position: { x: box.width * 0.5, y: box.height * 0.5 } });
  await expect(out).toHaveAttribute('data-zoom', '2.50');
  await out.dblclick({ position: { x: box.width * 0.5, y: box.height * 0.5 } });
  await expect(out).toHaveAttribute('data-zoom', '1.00');

  // Auf dem Handy: zweimal kurz tippen vergrößert, nochmal zweimal tippen zeigt wieder alles
  if (test.info().project.name === 'mobile') {
    const tb = await out.boundingBox();
    const tx = tb.x + tb.width * 0.3, ty = tb.y + tb.height * 0.4;
    await page.touchscreen.tap(tx, ty);
    await page.touchscreen.tap(tx, ty);
    await expect(out).toHaveAttribute('data-zoom', '2.50');
    await page.waitForTimeout(700);
    await page.touchscreen.tap(tx, ty);
    await page.touchscreen.tap(tx, ty);
    await expect(out).toHaveAttribute('data-zoom', '1.00');

    // Mit zwei Fingern auseinanderziehen: erst vergrößert per Doppeltippen, dann weiter aufziehen
    await page.waitForTimeout(700);
    await page.touchscreen.tap(tx, ty);
    await page.touchscreen.tap(tx, ty);
    await expect(out).toHaveAttribute('data-zoom', '2.50');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, d) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: tx - d, y: ty, id: 1 }, { x: tx + d, y: ty, id: 2 }],
      });
    await touch('touchStart', 20);
    for (const d of [30, 40, 50]) await touch('touchMove', d);
    await touch('touchEnd', 0);
    await expect.poll(async () => +(await out.getAttribute('data-zoom'))).toBeGreaterThan(5);
  }
});

test('Vollbild: alle Termine in einer Zeile, hochkant gedreht, Zoom und Schließen', async ({ page }, info) => {
  await openApp(page);
  const dates = ['2025-12-08', '2025-12-14', '2026-10-29'];
  await addPhotoAsNewPose(page, 'Vorne V', '#557799');
  await page.locator('#date').fill(dates[0]);
  await saveSelection(page);
  for (const [i, color] of ['#995577', '#779955'].entries()) {
    await page.locator('[data-v=add]').click();
    await page.setInputFiles('#file', { name: `b${i}.png`, mimeType: 'image/png', buffer: await syntheticPng(page, color) });
    await expect(page.locator('#st')).toHaveText('Foto geladen.');
    await page.locator('#extraRows [data-xi="0"]').fill('Vorne V');
    await page.locator('#extraRows [data-xadd="0"]').click();
    await page.locator('#date').fill(dates[i + 1]);
    await saveSelection(page);
  }
  // alle drei Termine auswählen
  await page.getByText('14. Dez. 2025').first().click();
  await page.locator('#fsOpen').click();
  const fsOut = page.locator('#fsOut');
  await expect(page.locator('#fs')).toBeVisible();
  await expect(fsOut).toHaveAttribute('data-cols', '3');
  const mobile = info.project.name === 'mobile';
  await expect(page.locator('#fs')).toHaveClass(mobile ? /rot/ : /^$/);
  // passt in den Bildschirm
  const vp = page.viewportSize(), b = await fsOut.boundingBox();
  expect(b.x).toBeGreaterThanOrEqual(-1);
  expect(b.y).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 1);
  // hochkant gedreht: das Bild ist auf dem Bildschirm höher als breit
  if (mobile) expect(b.height).toBeGreaterThan(b.width);

  await fsOut.dblclick({ position: { x: b.width * 0.5, y: b.height * 0.5 } });
  await expect(fsOut).toHaveAttribute('data-zoom', '2.50');
  const c1 = (await fsOut.getAttribute('data-center')).split(',').map(Number);
  // nach unten ziehen: hochkant (gedreht) verschiebt das waagerecht, sonst senkrecht
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy + 40, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => fsOut.getAttribute('data-center')).not.toBe(c1.join(','));
  const c2 = (await fsOut.getAttribute('data-center')).split(',').map(Number);
  if (mobile) {
    expect(c2[0]).toBeLessThan(c1[0]);
    expect(Math.abs(c2[1] - c1[1])).toBeLessThan(2);
  } else {
    expect(c2[1]).toBeLessThan(c1[1]);
    expect(Math.abs(c2[0] - c1[0])).toBeLessThan(2);
  }

  await page.locator('#fsClose').click();
  await expect(page.locator('#fs')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
  // wieder geöffnet: Zoom zurückgesetzt; Esc schließt
  await page.locator('#fsOpen').click();
  await expect(fsOut).toHaveAttribute('data-zoom', '1.00');
  await page.keyboard.press('Escape');
  await expect(page.locator('#fs')).toBeHidden();
});

test('Vollbild: Pose wechseln mit Pfeiltasten, Knöpfen und Wischen', async ({ page }, info) => {
  await openApp(page);
  for (const [name, color] of [['Pose A', '#557799'], ['Pose B', '#995577'], ['Pose C', '#779955']]) {
    await page.locator('[data-v=add]').click();
    await addPhotoAsNewPose(page, name, color);
    await saveSelection(page);
  }
  await page.locator('#poseTabs button', { hasText: 'Pose A' }).click();
  await page.locator('#fsOpen').click();
  const title = page.locator('#fsTitle');
  await expect(title).toHaveText('Pose A1 / 3');
  await expect(page.locator('#fsPrev')).toBeDisabled();
  await expect(page.locator('#fsHint')).toContainText(info.project.name === 'mobile' ? 'wischen wechselt die Pose' : '← → wechselt die Pose');

  // Tastatur; am Ende bleibt es stehen
  await page.keyboard.press('ArrowRight');
  await expect(title).toHaveText('Pose B2 / 3');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(title).toHaveText('Pose A1 / 3');

  // Knöpfe
  await page.locator('#fsNext').click();
  await page.locator('#fsNext').click();
  await expect(title).toHaveText('Pose C3 / 3');
  await expect(page.locator('#fsNext')).toBeDisabled();
  await expect(page.locator('#fsOut')).toHaveAttribute('data-zoom', '1.00');

  // Wischen zur vorigen Pose: quer zum Bild nach rechts; hochkant ist die Bühne gedreht, dann nach unten
  const mobile = info.project.name === 'mobile';
  const b = await page.locator('#fsOut').boundingBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const [dx, dy] = mobile ? [0, 120] : [160, 0];
  await page.mouse.move(cx - dx / 2, cy - dy / 2);
  await page.mouse.down();
  await page.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 5 });
  await page.mouse.up();
  await expect(title).toHaveText('Pose B2 / 3');
  // kleine Bewegung wechselt nicht
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 20, cy + 20, { steps: 2 });
  await page.mouse.up();
  await expect(title).toHaveText('Pose B2 / 3');

  // nach dem Schließen ist die gewechselte Pose ausgewählt
  await page.keyboard.press('Escape');
  await expect(page.locator('#poseTabs button.on')).toContainText('Pose B');
});

test('Gewählte Termine gehen beim Posenwechsel mit, auch im Vollbild', async ({ page }) => {
  await openApp(page);
  const add = async (pose, day) => {
    await page.locator('[data-v=add]').click();
    await page.setInputFiles('#file', { name: 'f.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#557799') });
    await expect(page.locator('#st')).toHaveText('Foto geladen.');
    await page.locator('#extraRows [data-xi="0"]').fill(pose);
    await page.locator('#extraRows [data-xadd="0"]').click();
    await page.locator('#date').fill(day);
    await saveSelection(page);
  };
  for (const d of ['2025-01-01', '2025-02-01', '2025-03-01']) for (const p of ['Pose A', 'Pose B']) await add(p, d);
  await add('Pose C', '2025-04-01');
  const sel = () => page.$$eval('#strip .tile.sel span', (s) => s.map((x) => x.textContent));
  const tab = (name) => page.locator('#poseTabs button', { hasText: name }).click();

  // A: alle drei Termine; B übernimmt sie
  await tab('Pose A');
  await expect.poll(sel).toEqual(['1. Jan. 2025', '1. März 2025']);
  await page.locator('#strip .tile', { hasText: '1. Feb. 2025' }).click();
  await tab('Pose B');
  await expect.poll(sel).toEqual(['1. Jan. 2025', '1. Feb. 2025', '1. März 2025']);
  // B: Januar abwählen, dann im Vollbild wechseln
  await page.locator('#strip .tile', { hasText: '1. Jan. 2025' }).click();
  await page.locator('#fsOpen').click();
  const cols = page.locator('#fsOut');
  await expect(cols).toHaveAttribute('data-cols', '2');
  // C hat an keinem der Tage ein Bild: eigene Auswahl
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fsTitle')).toContainText('Pose C');
  await expect(cols).toHaveAttribute('data-cols', '1');
  // zurück zu B: Bs Auswahl ist noch da, und A übernimmt sie
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#fsTitle')).toContainText('Pose B');
  await expect(cols).toHaveAttribute('data-cols', '2');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#fsTitle')).toContainText('Pose A');
  await expect(cols).toHaveAttribute('data-cols', '2');
  await page.keyboard.press('Escape');
  await expect.poll(sel).toEqual(['1. Feb. 2025', '1. März 2025']);
});

test('Auswahl „Ausrichten nach“ bleibt je Pose gespeichert, auch nach dem Neuladen', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Arme vorne', '#557799');
  await page.locator('#date').fill('2025-12-08');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await page.locator('#extraRows [data-xi="0"]').fill('Arme vorne');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2025-12-14');
  await saveSelection(page);
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'ls navel');
  await page.locator('#openEd').click();
  await page.locator('#use [data-k=navel]').uncheck();
  await page.locator('#use [data-k=nose]').check();
  // Testbild ohne Person: Schultern und Halsgrube passen zueinander
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'ls nose');

  // zweite Pose: dort gilt der Standard
  await page.locator('[data-v=add]').click();
  await addPhotoAsNewPose(page, 'Andere Pose', '#775533');
  await saveSelection(page);
  await page.locator('#poseTabs button', { hasText: 'Andere Pose' }).click();
  await page.locator('#openEd').click();
  await expect(page.locator('#use [data-k=navel]')).toBeChecked();
  await expect(page.locator('#use [data-k=nose]')).not.toBeChecked();

  await page.reload();
  await expect(page.locator('#st')).toHaveText('Bereit.', { timeout: 60_000 });
  await page.locator('[data-v=cmp]').click();
  await page.locator('#poseTabs button', { hasText: 'Arme vorne' }).click();
  await expect(page.locator('#out')).toHaveAttribute('data-lines', 'ls nose');
  await page.locator('#openEd').click();
  await expect(page.locator('#use [data-k=navel]')).not.toBeChecked();
  await expect(page.locator('#use [data-k=nose]')).toBeChecked();
  await page.locator('#poseTabs button', { hasText: 'Andere Pose' }).click();
  await expect(page.locator('#use [data-k=navel]')).toBeChecked();
});

test('Aufnahme: Ausschnitt wird mit der Vorlage verglichen, nicht fest Kopf bis Füße', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async () => {
    const { fitMessage } = await import(new URL('js/camera.js', location.href).href);
    // Person von Kopf (y 0,1) bis unter die Knie; Füße (27/28) außerhalb des Bildes
    const y = { 0: 0.1, 7: 0.1, 8: 0.1, 11: 0.25, 12: 0.25, 23: 0.55, 24: 0.55, 25: 0.8, 26: 0.8, 27: 1.05, 28: 1.05 };
    const lm = (dy = 0, f = 1) => Array.from({ length: 33 }, (_, i) => ({ x: 0.5 + (i % 2 ? 0.05 : -0.05), y: 0.5 + ((y[i] ?? 0.5) - 0.5) * f + dy, visibility: 0.9 }));
    const tpl = { parts: ['Kopf', 'Schultern', 'Hüfte', 'Knie'], torso: 300, scale: 1 };
    return {
      wieVorlage: fitMessage(lm(), tpl, { torso: 300, scale: 1 }),
      zuNah: fitMessage(lm(), tpl, { torso: 360, scale: 1 }),
      zuWeit: fitMessage(lm(), tpl, { torso: 240, scale: 1 }),
      knieFehlen: fitMessage(lm(0.3), tpl, { torso: 300, scale: 1 }),
      ohneVorlage: fitMessage(lm(), null, null),
      ohneVorlageKopfFehlt: fitMessage(lm(-0.2), null, null),
    };
  });
  expect(r.wieVorlage).toEqual({ ok: true, text: '✓ Ausschnitt wie in der Vorlage (Kopf bis Knie)' });
  expect(r.zuNah.ok).toBe(false);
  expect(r.zuNah.text).toContain('weiter weg');
  expect(r.zuWeit.text).toContain('näher ran');
  expect(r.knieFehlen.ok).toBe(false);
  expect(r.knieFehlen.text).toMatch(/^Knie nicht im Bild/);
  expect(r.ohneVorlage).toEqual({ ok: true, text: '✓ Im Bild: Kopf bis Knie' });
  expect(r.ohneVorlageKopfFehlt.ok).toBe(false);
  expect(r.ohneVorlageKopfFehlt.text).toMatch(/^Kopf nicht im Bild/);
});

test('Termine: einzelne Bilder und ganze Termine löschen', async ({ page }) => {
  await openApp(page);
  // 8.12.: Pose A · 14.12.: Pose A und Pose B
  const add = async (pose, day, color) => {
    await page.locator('[data-v=add]').click();
    await page.setInputFiles('#file', { name: 'f.png', mimeType: 'image/png', buffer: await syntheticPng(page, color) });
    await expect(page.locator('#st')).toHaveText('Foto geladen.');
    await page.locator('#extraRows [data-xi="0"]').fill(pose);
    await page.locator('#extraRows [data-xadd="0"]').click();
    await page.locator('#date').fill(day);
    await saveSelection(page);
  };
  await add('Pose A', '2025-12-08', '#557799');
  await add('Pose A', '2025-12-14', '#775599');
  await add('Pose B', '2025-12-14', '#997755');
  // Editor auf dem Bild von Pose B öffnen; es wird gleich unter „Termine“ gelöscht
  await page.locator('#openEd').click();
  await expect(page.locator('#edS')).toBeVisible();

  await page.locator('[data-v=data]').click();
  const rows = page.locator('#dlist .drow');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('summary')).toContainText('14. Dez. 2025');
  await expect(rows.nth(0).locator('summary')).toContainText('2 Bilder · Pose A, Pose B');
  await expect(rows.nth(1).locator('summary')).toContainText('8. Dez. 2025');

  // Einzelnes Bild: erst Rückfrage, „Behalten“ bricht ab
  await rows.nth(0).locator('summary').click();
  const imgB = rows.nth(0).locator('.dimg', { hasText: 'Pose B' });
  await imgB.locator('[data-delimg]').click();
  await expect(imgB.locator('[data-yesimg]')).toBeVisible();
  await imgB.locator('[data-noimg]').click();
  await expect(imgB.locator('[data-yesimg]')).toBeHidden();
  // Rückfrage wandert mit: nur ein Bild fragt gleichzeitig
  const imgA = rows.nth(0).locator('.dimg', { hasText: 'Pose A' });
  await imgA.locator('[data-delimg]').click();
  await imgB.locator('[data-delimg]').click();
  await expect(imgA.locator('[data-yesimg]')).toBeHidden();
  await expect(imgA.locator('[data-delimg]')).toBeVisible();
  await imgB.locator('[data-yesimg]').click();
  await expect(page.locator('#st')).toHaveText('Bild „Pose B“ vom 14. Dez. 2025 gelöscht.');
  // Der Termin bleibt aufgeklappt und hat noch ein Bild
  await expect(rows.nth(0)).toHaveAttribute('open', '');
  await expect(rows.nth(0).locator('summary')).toContainText('1 Bild · Pose A');
  await expect(page.locator('#plist')).toContainText('0 Bilder');

  // Ganzen Termin löschen, mit Rückfrage
  await rows.nth(1).locator('summary').click();
  await rows.nth(1).locator('[data-delday]').click();
  await expect(rows.nth(1).locator('[data-askday]')).toContainText('Termin 8. Dez. 2025 mit 1 Bild endgültig löschen?');
  await expect(rows.nth(1).locator('[data-delday]')).toBeHidden();
  await rows.nth(1).locator('[data-noday]').click();
  await expect(rows.nth(1).locator('[data-askday]')).toBeHidden();
  await rows.nth(1).locator('[data-delday]').click();
  await rows.nth(1).locator('[data-yesday]').click();
  await expect(page.locator('#st')).toHaveText('Termin 8. Dez. 2025 gelöscht (1 Bild).');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#storeTx')).toContainText('1 Bilder gespeichert');

  // Vergleich: Pose A hat noch einen Termin; der Editor mit dem gelöschten Bild ist zu
  await page.locator('[data-v=cmp]').click();
  await expect(page.locator('#edS')).toBeHidden();
  await page.locator('#poseTabs button', { hasText: 'Pose A' }).click();
  await expect(page.locator('#strip .tile')).toHaveCount(1);

  // Letzten Termin löschen: leere Liste
  await page.locator('[data-v=data]').click();
  await expect(rows.nth(0)).toHaveAttribute('open', '');
  await rows.nth(0).locator('[data-delday]').click();
  await rows.nth(0).locator('[data-yesday]').click();
  await expect(page.locator('#dlist')).toHaveText('Noch keine Bilder gespeichert.');
});

test('Technische Details zeigen, worauf die Erkennung rechnet', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-v=data]').click();
  await expect(page.locator('#nerdBody')).toBeHidden();
  await page.locator('#nerd summary').click();
  await expect(page.locator('#nerdBody')).toContainText('Rechnet auf');
  await expect(page.locator('#nerdBody')).toContainText(/Grafikkarte \(GPU\)|Prozessor \(CPU\)/);
  await expect(page.locator('#nerdBody')).toContainText('in dieser Sitzung noch keiner');
  await expect(page.locator('#nerdBody')).toContainText('0 Bilder in');
});

test('Rücken: Merkpunkte setzen, im anderen Bild vorschlagen und bestätigen', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Rücken 3', '#557799');
  await page.locator('#date').fill('2025-12-08');
  await saveSelection(page);
  await page.locator('[data-v=add]').click();
  await page.setInputFiles('#file', { name: 'b.png', mimeType: 'image/png', buffer: await syntheticPng(page, '#995577') });
  await expect(page.locator('#st')).toHaveText('Foto geladen.');
  await page.locator('#extraRows [data-xi="0"]').fill('Rücken 3');
  await page.locator('#extraRows [data-xadd="0"]').click();
  await page.locator('#date').fill('2025-12-14');
  await saveSelection(page);
  await expect(page.locator('#tx')).toContainText('ausgerichtet über Schultern.');

  const entries = () =>
    page.evaluate(async () => {
      const store = await import(new URL('js/store.js', location.href).href);
      return store.state.entries.filter((e) => e.pose === 'Rücken 3').sort((a, b) => a.date.localeCompare(b.date));
    });
  /** Punkt k des Bildes im Editor antippen */
  const tap = async (e, k) => {
    let box = await page.locator('#ed').boundingBox();
    // Punkt in die Mitte des Fensters scrollen (der Editor kann höher sein als das Fenster)
    await page.evaluate((y) => window.scrollBy(0, y - innerHeight / 2), box.y + e.pts[k][1] * (box.width / e.W));
    box = await page.locator('#ed').boundingBox();
    const sc = box.width / e.W;
    await page.mouse.click(box.x + e.pts[k][0] * sc, box.y + e.pts[k][1] * sc);
  };

  // Älteres Bild: Merkpunkte setzen (grob in der Mitte) und durch Antippen bestätigen
  await page.locator('#openEd').click();
  await expect(page.locator('#edMarks')).toBeVisible();
  await page.locator('#edMarks').click();
  await expect(page.locator('#edMarks')).toBeHidden();
  await expect(page.locator('#edHint')).toContainText('Türkis: Merkpunkte');
  let [old] = await entries();
  await tap(old, 'm1');
  await expect.poll(async () => (await entries())[0].moved).toEqual({ m1: true });
  await tap(old, 'm2');
  await expect.poll(async () => (await entries())[0].moved).toEqual({ m1: true, m2: true });

  // Referenz: Vorschlag erscheint von selbst, zählt aber erst nach dem Bestätigen
  await page.locator('#edSel').selectOption({ index: 1 });
  await expect.poll(async () => !!(await entries())[1].pts.m1).toBe(true);
  await expect(page.locator('#warn')).toContainText('Merkpunkte noch nicht bestätigt');
  const ref = (await entries())[1];
  await tap(ref, 'm1');
  await tap(ref, 'm2');
  await expect(page.locator('#tx')).toContainText('ausgerichtet über Merkpunkte.');
});

test('ältere Bilder bekommen beim Start einmalig den neuen Stand der Punkte', async ({ page }) => {
  await openApp(page);
  await addPhotoAsNewPose(page, 'Alt', '#557799');
  await saveSelection(page);
  // Eintrag auf den alten Stand zurücksetzen: ohne Versionsnummer
  await page.evaluate(async () => {
    const store = await import(new URL('js/store.js', location.href).href);
    const e = store.state.entries.find((x) => x.pose === 'Alt');
    delete e.ptsV;
    delete e.pv;
    await store.putEntry(e);
  });
  await page.reload();
  await expect(page.locator('#st')).toHaveText('Bereit.');
  const e = await page.evaluate(async () => {
    const store = await import(new URL('js/store.js', location.href).href);
    return store.state.entries.find((x) => x.pose === 'Alt');
  });
  expect(e.ptsV).toBe(3);
  // Testbild ohne Person: keine Brustwarzen erfunden
  expect(e.pts.nl).toBeUndefined();
});
