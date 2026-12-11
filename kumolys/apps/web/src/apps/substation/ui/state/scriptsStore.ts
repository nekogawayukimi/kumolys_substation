// Scripts Lua installés (format Automation 4) : liste pour le menu Boîte à outils › Scripts,
// dernier script lancé (« Répéter le dernier script ») et journal des exécutions de la session.

import { create } from 'zustand';
import { SUBLIME } from '../../edition';
import { BASE_PACK_NAMESPACE } from '../../lua/pack/basePack';
import type { SubstationScriptInfo, SubstationScriptPolicy } from '@kumolys/shared';
import { scriptLibrary, type ScriptLibrary } from '../../lua/library';

export interface ScriptCommandRef {
  scriptId: number;
  macro: number;
  /** Nom affiché de la commande (« Karaoké/Découper les syllabes »). */
  name: string;
}

export interface ScriptJournalEntry {
  at: string;
  script: string;
  command: string;
  outcome: 'applied' | 'unchanged' | 'cancelled' | 'stopped' | 'timeout' | 'error' | 'skipped';
  detail?: string;
  log: string[];
}

interface ScriptsState {
  loaded: boolean;
  loading: boolean;
  error: string | null;
  policy: SubstationScriptPolicy;
  timeoutSec: number;
  scripts: SubstationScriptInfo[];
  lastRun: ScriptCommandRef | null;
  journal: ScriptJournalEntry[];
  /** Scripts du compte (par défaut) ou de l'ordinateur, choisis par l'hôte. */
  library: ScriptLibrary;
  setLibrary: (library: ScriptLibrary) => void;
  refresh: () => Promise<void>;
  setLastRun: (ref: ScriptCommandRef) => void;
  addJournal: (entry: ScriptJournalEntry) => void;
}

const JOURNAL_MAX = 50;
// Le journal est gardé pour l'onglet : l'éditeur et la fenêtre des réglages (pages différentes
// de la même origine) le partagent.
const JOURNAL_KEY = 'substation.scripts.journal';

function loadJournal(): ScriptJournalEntry[] {
  try {
    const raw = sessionStorage.getItem(JOURNAL_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ScriptJournalEntry[]) : [];
  } catch {
    return [];
  }
}

function saveJournal(journal: ScriptJournalEntry[]): void {
  try {
    sessionStorage.setItem(JOURNAL_KEY, JSON.stringify(journal));
  } catch {
    // Stockage indisponible : journal gardé en mémoire seulement.
  }
}

export const useScriptsStore = create<ScriptsState>((set, get) => ({
  loaded: false,
  loading: false,
  error: null,
  policy: 'catalog',
  timeoutSec: 60,
  scripts: [],
  lastRun: null,
  journal: loadJournal(),
  library: scriptLibrary(),
  setLibrary: (library) => set({ library }),
  refresh: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const res = await get().library.list();
      const lastRun = get().lastRun;
      const stillThere =
        lastRun && res.scripts.some((s) => s.id === lastRun.scriptId && s.enabled) ? lastRun : null;
      set({
        loaded: true,
        loading: false,
        error: null,
        policy: res.policy,
        timeoutSec: res.limits.timeoutSec,
        scripts: res.scripts,
        lastRun: stillThere,
      });
    } catch (err) {
      set({
        loaded: true,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
  setLastRun: (ref) => set({ lastRun: ref }),
  addJournal: (entry) => {
    const journal = [entry, ...loadJournal()].slice(0, JOURNAL_MAX);
    saveJournal(journal);
    set({ journal });
  },
}));

/** Commandes proposées dans le menu : scripts activés et utilisables, macros seulement. */
export function menuCommands(state: Pick<ScriptsState, 'scripts' | 'policy'>): {
  group: string | null;
  items: (ScriptCommandRef & { label: string })[];
}[] {
  if (state.policy === 'nobody') return [];
  const groups = new Map<string | null, (ScriptCommandRef & { label: string })[]>();
  for (const s of state.scripts) {
    if (!s.enabled || s.meta.compat === 'incompatible') continue;
    // Kumolys SubLime : le pack « Outils de base » est rangé dans la Boîte à outils.
    if (SUBLIME && s.meta.namespace === BASE_PACK_NAMESPACE) continue;
    for (const m of s.meta.macros) {
      // Les noms « Groupe/Commande » forment des groupes, comme dans le format d'origine.
      const slash = m.name.indexOf('/');
      const group = slash > 0 ? m.name.slice(0, slash).trim() : null;
      const label = slash > 0 ? m.name.slice(slash + 1).trim() : m.name;
      const list = groups.get(group) ?? [];
      list.push({ scriptId: s.id, macro: m.index, name: m.name, label });
      groups.set(group, list);
    }
  }
  const out = [...groups.entries()].map(([group, items]) => ({
    group,
    items: items.sort((a, b) => a.label.localeCompare(b.label)),
  }));
  // Commandes sans groupe d'abord, puis groupes par ordre alphabétique.
  return out.sort((a, b) =>
    a.group === null ? -1 : b.group === null ? 1 : a.group.localeCompare(b.group),
  );
}
