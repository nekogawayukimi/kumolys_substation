import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { editionDefines } from './scripts/edition.mjs';

const version = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
    version: string;
  }
).version;

/** Kumolys Substation ou Kumolys SubLime (src/shared/edition.ts). */
const EDITION = editionDefines();

/** Sources de l'éditeur reprises de Kumolys (scripts/sync-kumolys.mjs). */
const KUMOLYS_WEB = resolve(import.meta.dirname, 'kumolys/apps/web/src');

export default defineConfig({
  main: {
    define: EDITION,
    // Modules du serveur Kumolys repris pour FFmpeg et la traduction (scripts/sync-kumolys.mjs).
    resolve: {
      alias: {
        '@kumolys/shared': resolve(import.meta.dirname, 'kumolys/packages/shared/src/index.ts'),
      },
    },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          // OCR des sous-titres incrustés : fil de travail (ONNX Runtime, FFmpeg).
          ocrWorker: resolve('src/main/ocr/worker.ts'),
        },
        external: ['onnxruntime-node'],
      },
    },
  },
  preload: {
    define: EDITION,
    // Fenêtre isolée (sandbox) : le pont doit être en CommonJS.
    build: {
      outDir: 'out/preload',
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    // Polices du rendu ASS et logo de l'éditeur, repris de Kumolys (/substation/…).
    publicDir: resolve('kumolys/apps/web/public'),
    plugins: [react()],
    define: { __KUMOLYS_VERSION__: JSON.stringify(version), ...EDITION },
    resolve: {
      conditions: ['kumolys-source'],
      alias: { '@kumolys-web': KUMOLYS_WEB },
    },
    build: {
      outDir: 'out/renderer',
      target: 'chrome140',
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          instance: resolve('src/renderer/instance.html'),
        },
      },
    },
  },
});
