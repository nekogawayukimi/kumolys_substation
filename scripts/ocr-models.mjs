#!/usr/bin/env node
/**
 * Prépare les fichiers de la version GitHub « ocr-models-N » (modèles et dictionnaires de
 * l'OCR des sous-titres) dans le dossier donné, en vérifiant chaque empreinte SHA-256 de
 * src/main/ocr/models.json :
 *  - modèles ONNX : copiés depuis ModelScope (RapidOCR v3.10.0, Apache-2.0) ;
 *  - dictionnaires : tirés du paquet PyPI wordninja-enhanced (MIT), recompressés en gzip
 *    (l'empreinte porte sur le texte décompressé).
 * Usage : node scripts/ocr-models.mjs <dossier>
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const out = process.argv[2];
if (!out) throw new Error('Usage : node scripts/ocr-models.mjs <dossier>');
mkdirSync(out, { recursive: true });
const models = JSON.parse(
  readFileSync(new URL('../src/main/ocr/models.json', import.meta.url), 'utf8'),
);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const MODELSCOPE = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/';

let wheelDir = null;
for (const m of models) {
  let data;
  let check;
  if (m.gzip) {
    if (!wheelDir) {
      wheelDir = mkdtempSync(path.join(tmpdir(), 'wordninja-'));
      execFileSync(
        'python3',
        [
          '-m',
          'pip',
          'download',
          '--no-deps',
          '--only-binary=:all:',
          'wordninja-enhanced',
          '-d',
          wheelDir,
        ],
        { stdio: 'inherit' },
      );
      const wheel = readdirSync(wheelDir).find((f) => f.endsWith('.whl'));
      execFileSync('python3', ['-m', 'zipfile', '-e', path.join(wheelDir, wheel), wheelDir]);
    }
    const lang = m.id.replace('spacing-', '');
    const text = execFileSync(
      'xz',
      ['-dc', path.join(wheelDir, 'wordninja_enhanced', 'resources', `${lang}_dict.txt.xz`)],
      {
        maxBuffer: 512 * 1024 * 1024,
      },
    );
    check = sha(text);
    data = gzipSync(text, { level: 9 });
  } else {
    const res = await fetch(MODELSCOPE + m.origin);
    if (!res.ok) throw new Error(`${m.file} : HTTP ${res.status}`);
    data = Buffer.from(await res.arrayBuffer());
    check = sha(data);
  }
  if (check !== m.sha256) throw new Error(`${m.file} : empreinte inattendue (${check}).`);
  writeFileSync(path.join(out, m.file), data);
  console.log(`✓ ${m.file} (${(data.length / 1048576).toFixed(1)} Mo)`);
}
