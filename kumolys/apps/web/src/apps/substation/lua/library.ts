// Scripts installés : liés au compte de l'instance (cloud) ou fichiers de l'ordinateur (hôte).

import type {
  SubstationCatalogScript,
  SubstationScriptAdminSettings,
  SubstationScriptInfo,
  SubstationScriptMeta,
  SubstationScriptsResponse,
} from '@kumolys/shared';
import type { HostScripts } from './hostScripts';
import { apiFetch } from '../ui/lib/http';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Erreur ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string }; message?: string };
      message = body.error?.message ?? body.message ?? message;
    } catch {
      // Réponse sans corps JSON.
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export interface ScriptLibrary {
  /** Scripts liés au compte (cloud) ou fichiers de l'ordinateur. */
  readonly kind: 'account' | 'device';
  list(): Promise<SubstationScriptsResponse>;
  source(id: number): Promise<string>;
  siblings(id: number): Promise<Record<string, string>>;
  add(fileName: string, source: string, meta: SubstationScriptMeta): Promise<SubstationScriptInfo>;
  setEnabled(id: number, enabled: boolean): Promise<void>;
  remove(id: number): Promise<void>;
  /** Catalogue de l'instance (cloud seulement). */
  catalog(): Promise<SubstationCatalogScript[]>;
  installFromCatalog(catalogId: number): Promise<SubstationScriptInfo>;
}

const accountLibrary: ScriptLibrary = {
  kind: 'account',
  list: async () => json<SubstationScriptsResponse>(await apiFetch('/api/scripts')),
  source: async (id) => {
    const res = await apiFetch(`/api/scripts/${id}/source`);
    if (!res.ok) throw new Error(`Erreur ${res.status}`);
    return res.text();
  },
  siblings: () => Promise.resolve({}),
  add: async (fileName, source, meta) =>
    json<SubstationScriptInfo>(
      await apiFetch('/api/scripts', jsonInit('POST', { fileName, source, meta })),
    ),
  setEnabled: async (id, enabled) => {
    await json<SubstationScriptInfo>(
      await apiFetch(`/api/scripts/${id}`, jsonInit('PATCH', { enabled })),
    );
  },
  remove: async (id) => {
    const res = await apiFetch(`/api/scripts/${id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`Erreur ${res.status}`);
  },
  catalog: async () => json<SubstationCatalogScript[]>(await apiFetch('/api/scripts/catalog')),
  installFromCatalog: async (catalogId) =>
    json<SubstationScriptInfo>(
      await apiFetch(`/api/scripts/catalog/${catalogId}/install`, jsonInit('POST', {})),
    ),
};

/** Scripts de l'ordinateur si l'hôte en fournit (`host`), sinon ceux du compte. */
export function scriptLibrary(host?: HostScripts): ScriptLibrary {
  if (!host) return accountLibrary;
  return {
    kind: 'device',
    list: () => host.list(),
    source: (id) => host.source(id),
    siblings: (id) => host.siblings?.(id) ?? Promise.resolve({}),
    add: (f, s, m) => host.add(f, s, m),
    setEnabled: (id, e) => host.setEnabled(id, e),
    remove: (id) => host.remove(id),
    catalog: () => Promise.resolve([]),
    installFromCatalog: () => Promise.reject(new Error('Catalogue indisponible ici.')),
  };
}

/** Administration (cloud) : réglages et catalogue de l'instance. */
export const scriptAdmin = {
  settings: async () =>
    json<SubstationScriptAdminSettings>(await apiFetch('/api/admin/scripts/settings')),
  saveSettings: async (s: SubstationScriptAdminSettings) =>
    json<SubstationScriptAdminSettings>(
      await apiFetch('/api/admin/scripts/settings', jsonInit('PUT', s)),
    ),
  catalog: async () =>
    json<SubstationCatalogScript[]>(await apiFetch('/api/admin/scripts/catalog')),
  add: async (fileName: string, source: string, meta: SubstationScriptMeta) =>
    json<SubstationCatalogScript>(
      await apiFetch('/api/admin/scripts/catalog', jsonInit('POST', { fileName, source, meta })),
    ),
  setEnabled: async (id: number, enabled: boolean) =>
    json<SubstationCatalogScript>(
      await apiFetch(`/api/admin/scripts/catalog/${id}`, jsonInit('PATCH', { enabled })),
    ),
  remove: async (id: number) => {
    await apiFetch(`/api/admin/scripts/catalog/${id}`, { method: 'DELETE' });
  },
};
