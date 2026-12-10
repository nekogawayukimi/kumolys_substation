import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { editionDefines } from './scripts/edition.mjs';

/**
 * Interface de Kumolys Substation pour Android (Capacitor) : mêmes sources que l'app de
 * bureau, avec un pont natif à la place du processus principal d'Electron (src/mobile).
 * Sortie dans out/mobile, copiée dans l'APK par `npx cap sync android`.
 */
const version = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
    version: string;
  }
).version;

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/mobile/web'),
  base: '/',
  // Polices du rendu ASS et logo de l'éditeur, repris de Kumolys (/substation/…).
  publicDir: resolve(import.meta.dirname, 'kumolys/apps/web/public'),
  plugins: [react()],
  define: { __KUMOLYS_VERSION__: JSON.stringify(version), ...editionDefines() },
  resolve: {
    conditions: ['kumolys-source'],
    alias: { '@kumolys-web': resolve(import.meta.dirname, 'kumolys/apps/web/src') },
  },
  server: { fs: { allow: [resolve(import.meta.dirname)] } },
  build: {
    outDir: resolve(import.meta.dirname, 'out/mobile'),
    emptyOutDir: true,
    // WebView d'Android à jour (mise à jour par le Play Store, ou Android 10 et plus).
    target: 'chrome111',
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'src/mobile/web/index.html'),
        instance: resolve(import.meta.dirname, 'src/mobile/web/instance.html'),
      },
    },
  },
});
