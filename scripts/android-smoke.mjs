#!/usr/bin/env node
/**
 * Essai de l'APK dans l'émulateur Android (CI) : l'app démarre, l'écran de connexion
 * s'affiche, puis — instance factice enregistrée par le débogage de la WebView — l'accueil,
 * un nouveau projet (liste, écran « Ligne N » sur téléphone) et le mode paysage.
 * Captures dans le dossier donné en argument. La WebView se pilote par le protocole
 * DevTools (Runtime.evaluate) : Playwright ne sait pas s'y attacher.
 *
 *   node scripts/android-smoke.mjs <dossier des captures> <nom de l'appareil>
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'captures';
const label = process.argv[3] ?? 'telephone';
mkdirSync(out, { recursive: true });
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => {
  writeFileSync(
    `${out}/${label}-${name}.png`,
    execFileSync('adb', ['exec-out', 'screencap', '-p']),
  );
  console.log(`capture ${label}-${name}.png`);
};

adb('shell', 'am', 'start', '-W', '-n', 'app.kumolys.substation/.MainActivity');
await sleep(6000);
shot('1-connexion');

const pid = adb('shell', 'pidof', 'app.kumolys.substation');
adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
let ws;
let seq = 0;
const pending = new Map();
const errors = [];
async function connect() {
  const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
  const page = pages.find((p) => p.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.exceptionThrown')
      errors.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
  };
  await send('Runtime.enable');
}
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((r) => pending.set(id, r));
}
async function run(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.result?.exceptionDetails)
    throw new Error(`${expression}\n→ ${JSON.stringify(res.result.exceptionDetails)}`);
  return res.result?.result?.value;
}
const click = (selector, n = 0) =>
  run(
    `(() => { const el = document.querySelectorAll(${JSON.stringify(selector)})[${n}]; if (!el) throw new Error('introuvable : ${selector}'); el.click(); return true; })()`,
  );

await connect();
await run(`(() => {
  const now = Date.now() / 1000;
  localStorage.setItem('kumolys-substation.instances', JSON.stringify({ instances: [
    { origin: 'https://km.exemple.fr', version: '1.0.6', deviceId: 1, userName: 'Essai', exp: now + 180 * 86400 },
  ] }));
  location.reload();
})()`);
await sleep(5000);
await connect();
shot('2-accueil');
await click('.mb-btn--primary');
await sleep(1500);
await click('.mb-row');
await sleep(5000);
shot('3-nouveau-projet');
const lines = await run(`document.querySelectorAll('[data-line-id]').length`);
console.log('cartes de lignes :', lines);
if (lines > 0) {
  // Toucher une carte la choisit ; toucher la carte choisie ouvre « Ligne N ».
  await click('[data-line-id]');
  await sleep(500);
  if (!(await run(`!!document.querySelector('.ms-phone--line')`))) await click('[data-line-id]');
  await sleep(2500);
  shot('4-ligne');
}
adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
adb('shell', 'settings', 'put', 'system', 'user_rotation', label === 'tablette' ? '0' : '1');
await sleep(4000);
shot('5-paysage');
adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
ws.close();
if (errors.length) {
  console.error('Erreurs de la page :', errors);
  process.exit(1);
}
// La connexion DevTools garde Node en vie : on sort explicitement.
process.exit(0);
