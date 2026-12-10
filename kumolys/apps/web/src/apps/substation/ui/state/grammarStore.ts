import { create } from 'zustand';
import type { GrammarEngine, GrammarIssue, GrammarKind } from '../lib/grammar';

/** Résultat du correcteur pour une ligne (détections brutes, avant les filtres). */
export interface LineGrammar {
  text: string;
  language: string | null;
  issues: GrammarIssue[];
}

/**
 * État du correcteur pendant la session (non conservé) : il ne travaille que si le panneau
 * « Correcteur » est affiché (demande de Yukimi du 09/12/2026, comme le panneau ASS).
 */
interface GrammarState {
  engine: GrammarEngine | null;
  checking: boolean;
  failed: boolean;
  byLine: Record<string, LineGrammar>;
  /** Mots ignorés partout dans ce fichier. */
  ignoredWords: Set<string>;
  /** Détections ignorées à un endroit (voir issueKey). */
  ignoredHere: Set<string>;
  kindFilter: GrammarKind | 'all';
  scope: 'all' | 'selection';
  /** Détection affichée dans le panneau : ligne + index dans ses détections filtrées. */
  current: { lineId: string; index: number } | null;
  setResults: (
    engine: GrammarEngine,
    lines: Record<string, LineGrammar>,
    keep: Set<string>,
  ) => void;
  setChecking: (checking: boolean, failed?: boolean) => void;
  ignoreWord: (word: string) => void;
  ignoreHere: (key: string) => void;
  setKindFilter: (kind: GrammarKind | 'all') => void;
  setScope: (scope: 'all' | 'selection') => void;
  setCurrent: (current: { lineId: string; index: number } | null) => void;
  reset: () => void;
}

export const useGrammarStore = create<GrammarState>()((set) => ({
  engine: null,
  checking: false,
  failed: false,
  byLine: {},
  ignoredWords: new Set(),
  ignoredHere: new Set(),
  kindFilter: 'all',
  scope: 'all',
  current: null,
  setResults: (engine, lines, keep) =>
    set((s) => {
      const byLine: Record<string, LineGrammar> = {};
      for (const [id, value] of Object.entries(s.byLine)) if (keep.has(id)) byLine[id] = value;
      Object.assign(byLine, lines);
      return { engine, byLine, failed: false };
    }),
  setChecking: (checking, failed) => set((s) => ({ checking, failed: failed ?? s.failed })),
  ignoreWord: (word) => set((s) => ({ ignoredWords: new Set(s.ignoredWords).add(word) })),
  ignoreHere: (key) => set((s) => ({ ignoredHere: new Set(s.ignoredHere).add(key) })),
  setKindFilter: (kindFilter) => set({ kindFilter, current: null }),
  setScope: (scope) => set({ scope, current: null }),
  setCurrent: (current) => set({ current }),
  reset: () =>
    set({
      engine: null,
      checking: false,
      failed: false,
      byLine: {},
      ignoredWords: new Set(),
      ignoredHere: new Set(),
      current: null,
    }),
}));
