#!/usr/bin/env node
/**
 * Clé Ed25519 des mises à jour.
 *
 *   node scripts/update-key.mjs generate <clé.pem>         nouvelle paire (affiche la clé publique)
 *   node scripts/update-key.mjs backup <clé.pem> <copie>   copie de secours chiffrée (phrase secrète)
 *   node scripts/update-key.mjs restore <copie> <clé.pem>  retrouve la clé depuis la copie
 *
 * La phrase secrète est lue dans KUMOLYS_KEY_PASSPHRASE ou demandée au clavier.
 * Copie chiffrée : scrypt (N=2^17) + AES-256-GCM, au format JSON.
 */
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  scryptSync,
} from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const [cmd, a, b] = process.argv.slice(2);
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

async function passphrase() {
  if (process.env.KUMOLYS_KEY_PASSPHRASE) return process.env.KUMOLYS_KEY_PASSPHRASE;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const p = await rl.question('Phrase secrète : ');
  rl.close();
  return p;
}

function publicOf(pem) {
  return createPublicKey(createPrivateKey(pem))
    .export({ type: 'spki', format: 'der' })
    .subarray(-32)
    .toString('base64');
}

if (cmd === 'generate' && a) {
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  writeFileSync(a, pem, { mode: 0o600, flag: 'wx' });
  console.log(`Clé publique (UPDATE_PUBLIC_KEY) : ${publicOf(pem)}`);
} else if (cmd === 'backup' && a && b) {
  const pem = readFileSync(a, 'utf8');
  const pass = await passphrase();
  if (pass.length < 16) throw new Error('Phrase secrète trop courte (16 caractères minimum)');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(pass, salt, 32, SCRYPT);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(pem, 'utf8'), c.final()]);
  const out = {
    format: 'kumolys-update-key-backup/1',
    publicKey: publicOf(pem),
    kdf: { name: 'scrypt', ...SCRYPT, salt: salt.toString('base64') },
    cipher: {
      name: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: c.getAuthTag().toString('base64'),
    },
    data: data.toString('base64'),
  };
  writeFileSync(b, `${JSON.stringify(out, null, 2)}\n`, { mode: 0o600 });
  console.log(`Copie chiffrée écrite : ${b}`);
} else if (cmd === 'restore' && a && b) {
  const box = JSON.parse(readFileSync(a, 'utf8'));
  const pass = await passphrase();
  const { N, r, p, maxmem } = box.kdf;
  const key = scryptSync(pass, Buffer.from(box.kdf.salt, 'base64'), 32, { N, r, p, maxmem });
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(box.cipher.iv, 'base64'));
  d.setAuthTag(Buffer.from(box.cipher.tag, 'base64'));
  const pem = Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString(
    'utf8',
  );
  if (publicOf(pem) !== box.publicKey) throw new Error('Clé restaurée incohérente');
  writeFileSync(b, pem, { mode: 0o600, flag: 'wx' });
  console.log(`Clé restaurée : ${b} (publique ${box.publicKey})`);
} else {
  console.error('usage : update-key.mjs generate|backup|restore …');
  process.exit(2);
}
