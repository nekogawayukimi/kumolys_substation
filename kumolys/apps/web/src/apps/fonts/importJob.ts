import { useSyncExternalStore } from 'react';
import type { FontAnalysisItem, FontImportAction, FontTarget } from '@kumolys/shared';
import { compareVersions } from '@kumolys/shared';
import { filesApi, fontsApi } from '../../api';
import type { WindowFile } from '../../desktop/windows';
import { reloadFonts } from '../../fonts/library';

/**
 * Import de Kumolys Fonts : continue quand la fenêtre d'import est fermée (lecture des
 * fichiers puis ajout par lots), avec l'avancement en bas de la barre latérale.
 */

export interface ImportSource {
  name: string;
  read: () => Promise<Blob>;
}

export type ImportCategory = 'new' | 'newer' | 'present' | 'bad';

export interface ImportState {
  /** Fenêtre d'import affichée. */
  open: boolean;
  /** Qui l'affiche : « fonts » (Kumolys Fonts) ou un choix de police de Substation. */
  owner: string;
  sources: ImportSource[];
  token: string;
  items: FontAnalysisItem[];
  actions: Record<number, FontImportAction>;
  target: FontTarget;
  /** Collection où ranger les familles ajoutées (0 : aucune). */
  collectionId: number;
  shareAll: boolean;
  reading: { done: number; total: number } | null;
  paused: boolean;
  committing: { done: number; total: number } | null;
  error: string;
  /** Dernier import terminé (ajoutées, gardées pour soi). */
  result: { added: number; keptPrivate: number } | null;
  /** Déjà ajoutées (un lot a échoué ensuite : on ne les renvoie pas). */
  committed: number[];
}

const EMPTY: ImportState = {
  open: false,
  owner: 'fonts',
  sources: [],
  token: '',
  items: [],
  actions: {},
  target: { kind: 'user' },
  collectionId: 0,
  shareAll: false,
  reading: null,
  paused: false,
  committing: null,
  error: '',
  result: null,
  committed: [],
};

let state: ImportState = EMPTY;
const listeners = new Set<() => void>();
let readIndex = 0;
let running = false;
let generation = 0;

function set(patch: Partial<ImportState> | ((s: ImportState) => Partial<ImportState>)): void {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  for (const l of listeners) l();
}

export function useImportJob(): ImportState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function importState(): ImportState {
  return state;
}

export function kumolysSource(e: WindowFile): ImportSource {
  return {
    name: e.name,
    read: async () => {
      const entry = await filesApi.stat(e.space, e.path);
      const res = await fetch(filesApi.contentUrl(entry.id), { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`${e.name} : ${res.status}`);
      return res.blob();
    },
  };
}

export function localSource(f: File): ImportSource {
  return { name: f.name, read: () => Promise.resolve(f) };
}

/** Catégorie d'une police lue : nouvelle, nouvelle version, déjà présente, illisible. */
export function categoryOf(it: FontAnalysisItem): ImportCategory {
  if (!it.font) return 'bad';
  const d = it.duplicateOf;
  if (!d) return 'new';
  if (d.version && it.font.version && compareVersions(it.font.version, d.version) > 0)
    return 'newer';
  return 'present';
}

function defaultAction(it: FontAnalysisItem): FontImportAction | undefined {
  const c = categoryOf(it);
  if (c === 'present') return 'skip';
  if (c === 'newer') return it.duplicateOf?.source === 'builtin' ? 'keep-both' : 'replace';
  return undefined;
}

/** Ouvre (ou rouvre) la fenêtre d'import, avec des fichiers à ajouter. */
export function openImport(
  sources: ImportSource[] = [],
  target?: FontTarget,
  owner?: string,
): void {
  const busy = state.reading || state.committing;
  if (!busy && !state.open && !state.items.length) {
    generation++;
    readIndex = 0;
    state = { ...EMPTY, ...(target ? { target } : {}) };
  }
  set((s) => ({
    open: true,
    owner: owner ?? s.owner,
    result: null,
    sources: [...s.sources, ...sources],
  }));
  if (sources.length) void readAll();
}

export function closeImportDialog(): void {
  set({ open: false });
}

/** Annule tout (fichiers lus oubliés). */
export function cancelImport(): void {
  generation++;
  readIndex = 0;
  running = false;
  state = EMPTY;
  for (const l of listeners) l();
}

export function setImport(patch: Partial<ImportState>): void {
  set(patch);
}

export function setPaused(paused: boolean): void {
  set({ paused });
  if (!paused) void readAll();
}

async function analyzeWithRetry(s: ImportSource, token: string) {
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await fontsApi.analyze(await s.read(), s.name, token || undefined);
    } catch (err) {
      last = err;
      // Coupure réseau ou serveur occupé : on réessaie (1 s, 3 s, 9 s).
      const msg = err instanceof Error ? err.message : '';
      const retry = err instanceof TypeError || /503|502|504|réseau|network/i.test(msg);
      if (!retry) break;
      await new Promise((r) => setTimeout(r, 1000 * 3 ** attempt));
    }
  }
  throw last;
}

async function readAll(): Promise<void> {
  if (running) return;
  running = true;
  const gen = generation;
  try {
    while (readIndex < state.sources.length && !state.paused && gen === generation) {
      const s = state.sources[readIndex]!;
      set({ reading: { done: readIndex, total: state.sources.length } });
      try {
        const r = await analyzeWithRetry(s, state.token);
        if (gen !== generation) return;
        set((st) => {
          const actions = { ...st.actions };
          for (const it of r.items) {
            const a = defaultAction(it);
            if (a) actions[it.index] = a;
          }
          return { token: r.token, items: [...st.items, ...r.items], actions };
        });
      } catch (err) {
        if (gen !== generation) return;
        set({ error: `${s.name} : ${err instanceof Error ? err.message : String(err)}` });
      }
      readIndex++;
    }
    if (gen === generation && readIndex >= state.sources.length) set({ reading: null });
  } finally {
    if (gen === generation) running = false;
  }
}

/** Polices qui seront ajoutées (non ignorées). */
export function addedIndices(s: ImportState): number[] {
  const done = new Set(s.committed);
  return s.items
    .filter((i) => i.font && !done.has(i.index) && (s.actions[i.index] ?? 'add') !== 'skip')
    .map((i) => i.index);
}

/** Ajoute par lots de 200, en arrière-plan ; la fenêtre peut être fermée. */
export async function commitImport(allowUnfreeShare: boolean): Promise<void> {
  const s = state;
  const indices = addedIndices(s);
  if (!indices.length || !s.token) return;
  const gen = generation;
  const confirm =
    s.shareAll && allowUnfreeShare
      ? s.items
          .filter((i) => i.font && i.font.licence !== 'libre' && i.font.licence !== 'restreinte')
          .map((i) => i.index)
      : [];
  const actions = Object.entries(s.actions).map(([index, action]) => ({
    index: Number(index),
    action,
  }));
  set({ open: false, committing: { done: 0, total: indices.length }, error: '' });
  let added = 0;
  let keptPrivate = 0;
  const families = new Set<string>();
  try {
    for (let i = 0; i < indices.length; i += 200) {
      const chunk = indices.slice(i, i + 200);
      const r = await fontsApi.commit({
        token: s.token,
        target: s.target,
        confirmShare: confirm.filter((c) => chunk.includes(c)),
        actions: actions.filter((a) => chunk.includes(a.index)),
        indices: chunk,
        partial: i + 200 < indices.length,
      });
      if (gen !== generation) return;
      added += r.added.length;
      keptPrivate += r.keptPrivate.length;
      for (const f of r.added) families.add(f.family);
      set((st) => ({
        committing: { done: Math.min(indices.length, i + 200), total: indices.length },
        committed: [...st.committed, ...chunk],
      }));
      // Les polices apparaissent au fur et à mesure.
      void reloadFonts();
    }
    if (s.collectionId && families.size)
      await fontsApi.collectionItems(s.collectionId, [...families]);
    generation++;
    readIndex = 0;
    state = { ...EMPTY, result: { added, keptPrivate } };
    for (const l of listeners) l();
    await reloadFonts();
  } catch (err) {
    set({
      committing: null,
      open: true,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
