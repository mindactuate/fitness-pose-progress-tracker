// Tests mit einer echten Person im Bild: Posenerkennung, Video-Scan und Lernen aus Beispielen.
// Das Testbild stammt aus den öffentlichen MediaPipe-Testdaten und wird nur zur Laufzeit
// geladen (nicht im Repo). Ist es nicht erreichbar, werden die Tests übersprungen.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { test, expect, openApp, openCameraToPose } = require('./fixtures.cjs');

const IMG_URL = 'https://storage.googleapis.com/mediapipe-assets/pose.jpg';
const IMG = path.join(__dirname, '.cache', 'pose.jpg');

function ensureImage() {
  if (fs.existsSync(IMG)) return true;
  try {
    fs.mkdirSync(path.dirname(IMG), { recursive: true });
    execFileSync('curl', ['-sfL', '--max-time', '30', '-o', IMG, IMG_URL]);
    return fs.statSync(IMG).size > 10_000;
  } catch {
    try { fs.unlinkSync(IMG); } catch {}
    return false;
  }
}

/**
 * Nimmt im Browser ein ca. 12 s langes Testvideo auf (Canvas + MediaRecorder):
 * Pose A gehalten, Bewegung, Pose B (gespiegelt) gehalten, Bewegung, Pose A gehalten.
 */
async function makeVideo(page) {
  const imgB64 = fs.readFileSync(IMG).toString('base64');
  const res = await page.evaluate(async (imgB64) => {
    const im = new Image();
    im.src = 'data:image/jpeg;base64,' + imgB64;
    await im.decode();
    const W = 360, H = 640, c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const x = c.getContext('2d');
    const h = (W * im.height) / im.width;
    const frame = (mirror, angle) => {
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = '#88aacc';
      x.fillRect(0, 0, W, H);
      x.translate(W / 2, H / 2);
      x.rotate(angle);
      if (mirror) x.scale(-1, 1);
      x.drawImage(im, -W / 2, -h / 2, W, h);
    };
    const plan = [[3, false, 0], [1.5, false, 1], [3, true, 0], [1.5, true, -1], [3, false, 0]];
    const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 4e6 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    frame(false, 0);
    rec.start(500);
    const t0 = performance.now();
    const total = plan.reduce((s, p) => s + p[0], 0);
    await new Promise((done) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= total) return done();
        let acc = 0;
        for (const [d, mirror, move] of plan) {
          if (t < acc + d) {
            frame(mirror, move ? move * 0.5 * Math.sin((2 * Math.PI * (t - acc)) / d) : 0);
            break;
          }
          acc += d;
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    const blob = new Blob(chunks, { type: type.split(';')[0] });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { b64: btoa(s), type: blob.type };
  }, imgB64);
  return { name: `test.${res.type.includes('mp4') ? 'mp4' : 'webm'}`, mimeType: res.type, buffer: Buffer.from(res.b64, 'base64') };
}

test.describe('mit Person im Bild', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop', 'läuft nur einmal (rechenintensiv)');
    test.skip(!ensureImage(), 'Testbild nicht erreichbar');
  });

  test('Foto: Pose wird erkannt und per Regel vorgeschlagen', async ({ page }) => {
    await openApp(page);
    await page.setInputFiles('#file', IMG);
    await expect(page.locator('#st')).toHaveText('Foto geladen.');
    // Ohne gespeicherte Beispiele: Vorschlag nach groben Regeln, vorausgewählt, zum Prüfen markiert
    await expect(page.locator('#poseRows .tile.sel')).toHaveCount(1);
    await expect(page.locator('#poseRows .prow2.check')).toHaveCount(1);
    await expect(page.locator('#extraS')).toBeHidden();
  });

  test('Video: gehaltene Posen werden gefunden, die App lernt aus gespeicherten Bildern', async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    const video = await makeVideo(page);

    // 1. Durchlauf: ohne Beispiele
    await page.setInputFiles('#file', video);
    await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 120_000 });
    const held = +(/(\d+) gehaltene Posen? erkannt/.exec(await page.textContent('#scanTx')) || [])[1];
    expect(held).toBeGreaterThanOrEqual(2);
    const picked = page.locator('#poseRows .prow2:has(.tile.sel[data-i])');
    await expect(picked).toHaveCount(1);
    const pose = await picked.getAttribute('data-row');
    await saveSelection1(page);

    // 2. Durchlauf: dieselbe Pose wird jetzt über das gespeicherte Beispiel sicher erkannt.
    // Diesmal ohne requestVideoFrameCallback, also auf dem Ausweichweg mit Springen im Video
    // (wie in älteren Browsern)
    await page.evaluate(() => delete HTMLVideoElement.prototype.requestVideoFrameCallback);
    await page.locator('[data-v=add]').click();
    await page.setInputFiles('#file', video);
    await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 120_000 });
    const row = page.locator(`#poseRows [data-row="${pose}"]`);
    await expect(row.locator('.badge.ok')).toHaveText('✓ sicher');
    await expect(row.locator('.tile.sel span')).toHaveText(/\d+ %$/);
    await page.locator('#saveSel').click();
    await expect(page.locator('#poseTabs button.on')).toHaveText(`${pose} (2)`);
    await expect(page.locator('#tx')).toContainText('Skalierung');
  });

  test('Aufnahme: Vorlage folgt der Pose vor der Kamera und meldet Treffer und Halten', async ({ page }) => {
    // Kamera durch ein Canvas mit dem Testbild ersetzen: zuerst ohne Person, dann mit
    const imgB64 = fs.readFileSync(IMG).toString('base64');
    await page.addInitScript((imgB64) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const im = new Image();
        im.src = 'data:image/jpeg;base64,' + imgB64;
        await im.decode();
        // Gleiches Seitenverhältnis wie das Foto, wie bei einer Kamera, die immer gleich steht
        const c = document.createElement('canvas');
        c.width = im.width;
        c.height = im.height;
        const x = c.getContext('2d');
        const draw = () => {
          x.fillStyle = '#88aacc';
          x.fillRect(0, 0, c.width, c.height);
          if (!window.__emptyCam) x.drawImage(im, 0, 0);
          requestAnimationFrame(draw);
        };
        draw();
        return c.captureStream(30);
      };
    }, imgB64);
    await openApp(page);
    // Pose aus dem Foto speichern (gibt den Fingerabdruck)
    await page.setInputFiles('#file', IMG);
    await expect(page.locator('#st')).toHaveText('Foto geladen.');
    const pose = await page.locator('#poseRows .prow2:has(.tile.sel[data-i])').getAttribute('data-row');
    await saveSelection1(page);
    await page.locator('[data-v=add]').click();

    await page.evaluate(() => (window.__emptyCam = true));
    await openCameraToPose(page);
    await expect(page.locator('#ghostSel')).toHaveValue('*');
    await expect(page.locator('#camFit')).toHaveText('Keine Person erkannt');
    await expect(page.locator('#camPose')).toBeHidden();
    await expect(page.locator('#stage')).not.toHaveClass(/match/);
    // Haltung wie im gespeicherten Bild: Treffer, nach 3 s gehalten
    await page.evaluate(() => (window.__emptyCam = false));
    await expect(page.locator('#stage')).toHaveClass(/match/);
    // Unter Last kann die Erkennung so langsam sein, dass „halten“ übersprungen wird
    await expect(page.locator('#camPose')).toHaveText(new RegExp(`✓ ${pose} (· halten|gehalten)`));
    await expect(page.locator('#stage')).toHaveClass(/held/, { timeout: 8000 });
    await expect(page.locator('#camPose')).toHaveText(`✓ ${pose} gehalten`);
    // Auch während der Aufnahme
    await page.locator('#camSetBtn').click();
    await page.locator('#camDelay [data-d="0"]').click();
    await page.locator('#camRecBtn').click();
    await expect(page.locator('#camRec')).toBeVisible();
    await expect(page.locator('#camPose')).toBeVisible();
    await page.waitForTimeout(1500); // sonst ist die Aufnahme unter Last noch leer
    await page.locator('#camRecBtn').click();
    await expect(page.locator('#st')).toHaveText('Fertig. Prüfe die Vorschläge.', { timeout: 90_000 });
    await expect(page.locator('#recSave')).toBeVisible();
  });
});

async function saveSelection1(page) {
  await page.locator('#saveSel').click();
  await expect(page.locator('#st')).toHaveText('1 Bild(er) gespeichert.');
}
