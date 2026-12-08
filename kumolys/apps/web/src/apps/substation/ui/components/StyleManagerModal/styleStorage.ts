import { apiFetch } from '../../lib/http';
import { DEFAULT_PROJECT_STYLES, type SubtitleStyle } from '@kumolys/subtitle-core';
import { useAuthStore } from '../../state/authStore';

// « Stockage » façon Aegisub : catalogues de styles réutilisables d'un projet
// à l'autre, indépendants du projet actif. Aegisub les stocke sur le disque
// de l'utilisateur.
//
// Persistance hybride (§9 "Stockage des styles", Ajouté 13/09/2026, étendu 13/09/2026 sur
// demande "mettre les Stockage des styles... dans la base de données") — même principe que
// `apps/web/src/lib/preferences.ts` : un utilisateur CONNECTÉ (local ou Nextcloud) a ses
// catalogues stockés en base (colonne `users.style_catalogs`, voir apps/server/src/db/migrate.ts
// et authStore.ts), synchronisés entre tous ses appareils. Un accès ANONYME (par lien seul,
// §5.1, sans compte) continue d'utiliser le localStorage du navigateur — propre à cet
// appareil/navigateur, exactement comme avant ce chantier. `loadCatalogs`/`saveCatalogs` sont
// donc désormais asynchrones (un appel réseau est possible côté compte connecté) ; ils
// choisissent la source au moment de l'appel via `useAuthStore.getState().user`, jamais figée à
// l'avance, pour refléter tout de suite une connexion/déconnexion survenue entre deux appels.

export const DEFAULT_CATALOG_NAME = 'Default';

const STORAGE_KEY = 'moetomo-style-storage-catalogs-v1';

export type StyleCatalogs = Record<string, SubtitleStyle[]>;

function seedDefaultCatalogs(): StyleCatalogs {
  return { [DEFAULT_CATALOG_NAME]: DEFAULT_PROJECT_STYLES.map((style) => ({ ...style })) };
}

function isValidCatalogs(value: unknown): value is StyleCatalogs {
  return (
    !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0
  );
}

function loadCatalogsLocal(): StyleCatalogs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedDefaultCatalogs();
    const parsed = JSON.parse(raw) as StyleCatalogs;
    if (!isValidCatalogs(parsed)) return seedDefaultCatalogs();
    return parsed;
  } catch {
    // Stockage indisponible (navigation privée, quota, etc.) : on retombe sur
    // un catalogue par défaut tenu en mémoire pour la session en cours.
    return seedDefaultCatalogs();
  }
}

function saveCatalogsLocal(catalogs: StyleCatalogs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(catalogs));
  } catch {
    // Écriture impossible : on continue silencieusement, l'état reste
    // correct en mémoire pour la session mais ne persistera pas.
  }
}

export async function loadCatalogs(): Promise<StyleCatalogs> {
  if (!useAuthStore.getState().user) return loadCatalogsLocal();
  try {
    const res = await apiFetch('/api/style-catalogs');
    if (!res.ok) return seedDefaultCatalogs();
    const { catalogs } = await res.json();
    return isValidCatalogs(catalogs) ? catalogs : seedDefaultCatalogs();
  } catch {
    // Réseau indisponible : catalogue par défaut pour cette session, sans écraser ce qui est
    // en base (voir saveCatalogs, qui n'écrit que si la lecture précédente a réussi côté appelant).
    return seedDefaultCatalogs();
  }
}

export async function saveCatalogs(catalogs: StyleCatalogs): Promise<void> {
  if (!useAuthStore.getState().user) {
    saveCatalogsLocal(catalogs);
    return;
  }
  try {
    await apiFetch('/api/style-catalogs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogs }),
    });
  } catch {
    // Pas bloquant : l'état reste correct en mémoire pour la session, la prochaine
    // sauvegarde (ou un rechargement une fois le réseau revenu) retentera.
  }
}

/** Nom disponible dans un catalogue : ajoute " (copie)", "(copie 2)"... si besoin. */
export function uniqueStyleName(
  existing: SubtitleStyle[],
  desiredName: string,
  excludeId?: string,
): string {
  const taken = new Set(existing.filter((s) => s.id !== excludeId).map((s) => s.name));
  if (!taken.has(desiredName)) return desiredName;
  let i = 2;
  let candidate = `${desiredName} (copie)`;
  while (taken.has(candidate)) {
    candidate = `${desiredName} (copie ${i})`;
    i += 1;
  }
  return candidate;
}

export function generateStyleId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `style-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
