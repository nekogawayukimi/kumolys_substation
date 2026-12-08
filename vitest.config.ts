import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    conditions: ['kumolys-source'],
    alias: { '@kumolys-web': resolve(import.meta.dirname, 'kumolys/apps/web/src') },
  },
  ssr: { resolve: { conditions: ['kumolys-source'], externalConditions: ['kumolys-source'] } },
  test: { include: ['test/**/*.test.ts'], server: { deps: { inline: [/@kumolys\//] } } },
});
