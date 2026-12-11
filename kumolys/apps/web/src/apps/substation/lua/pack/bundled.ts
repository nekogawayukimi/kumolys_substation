// Scripts livrés avec l'application (Kumolys SubLime) : le pack « Outils de base », proposé dans
// le catalogue des scripts de l'ordinateur et installé au premier lancement.

import type { SubstationCatalogScript, SubstationScriptInfo } from '@kumolys/shared';
import { inspectScript } from '../inspect';
import { BASE_PACK_FILE, BASE_PACK_NAMESPACE } from './basePack';
import basePackSource from './outils-de-base.lua?raw';

export interface BundledScript {
  /** Identifiant de catalogue (négatif : jamais confondu avec celui d'une instance). */
  id: number;
  fileName: string;
  namespace: string;
  version: string;
  source: string;
}

const versionOf = (src: string) => /^script_version\s*=\s*"([^"]*)"/m.exec(src)?.[1] ?? '';

export const BUNDLED_SCRIPTS: BundledScript[] = [
  {
    id: -1,
    fileName: BASE_PACK_FILE,
    namespace: BASE_PACK_NAMESPACE,
    version: versionOf(basePackSource),
    source: basePackSource,
  },
];

let catalogCache: Promise<SubstationCatalogScript[]> | null = null;

/** Catalogue des scripts livrés (lus une fois). */
export function bundledCatalog(): Promise<SubstationCatalogScript[]> {
  catalogCache ??= Promise.all(
    BUNDLED_SCRIPTS.map(async (b) => ({
      id: b.id,
      fileName: b.fileName,
      enabled: true,
      meta: await inspectScript(b.source, b.fileName),
      updatedAt: '',
    })),
  ).catch((err: unknown) => {
    catalogCache = null;
    throw err;
  });
  return catalogCache;
}

/** Script installé qui correspond à un script livré (même espace de noms). */
export function bundledFor(s: Pick<SubstationScriptInfo, 'meta'>): BundledScript | undefined {
  return BUNDLED_SCRIPTS.find((b) => b.namespace === s.meta.namespace);
}
