#!/usr/bin/env node
/**
 * Essai de l'APK dans l'émulateur Android (CI) : l'app démarre, l'écran de connexion
 * s'affiche, puis — instance factice enregistrée par le débogage de la WebView — l'accueil,
 * un nouveau projet sur téléphone (liste, écran « Ligne N ») et le mode calage en paysage.
 * Captures dans le dossier donné en argument.
 *
 *   node scripts/android-smoke.mjs <dossier des captures> <nom de l'appareil>
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'captures';
const label = process.argv[3] ?? 'telephone';
mkdirSync(out, { recursive: true });
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => {
  const png = execFileSync('adb', ['exec-out', 'screencap', '-p']);
  execFileSync('tee', [`${out}/${label}-${name}.png`], {
    input: png,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  console.log(`capture ${label}-${name}.png`);
};

adb('shell', 'am', 'start', '-W', '-n', 'app.kumolys.substation/.MainActivity');
await sleep(6000);
shot('1-connexion');

// Débogage de la WebView (APK de débogage seulement) pour préparer l'état.
const pid = adb('shell', 'pidof', 'app.kumolys.substation');
adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const page = browser.contexts()[0].pages()[0];
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.evaluate(() => {
  const now = Date.now() / 1000;
  localStorage.setItem(
    'kumolys-substation.instances',
    JSON.stringify({
      instances: [
        {
          origin: 'https://km.exemple.fr',
          version: '1.0.6',
          deviceId: 1,
          userName: 'Essai',
          exp: now + 180 * 86400,
        },
      ],
    }),
  );
});
await page.reload();
await sleep(4000);
shot('2-accueil');
await page
  .getByRole('button', { name: /Nouveau|New/ })
  .first()
  .click();
await sleep(1500);
await page.locator('.mb-row').first().click();
await sleep(4000);
shot('3-nouveau-projet');
await page.locator('[data-line-id]').first().click();
await page.locator('[data-line-id]').first().click();
await sleep(2500);
shot('4-ligne');
adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
adb('shell', 'settings', 'put', 'system', 'user_rotation', '1');
await sleep(4000);
shot('5-paysage');
adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
await browser.close().catch(() => undefined);
if (errors.length) {
  console.error('Erreurs de la page :', errors);
  process.exit(1);
}
