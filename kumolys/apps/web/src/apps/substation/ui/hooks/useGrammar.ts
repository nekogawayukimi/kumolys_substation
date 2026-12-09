import { useEffect, useMemo, useRef, useState } from 'react';
import type { SubtitleProject } from '@kumolys/subtitle-core';
import {
  checkTexts,
  filterIssues,
  lineLanguage,
  projectWords,
  toCheckable,
  toIssues,
  type GrammarIssue,
} from '../lib/grammar';
import { useGrammarStore, type LineGrammar } from '../state/grammarStore';
import { useUiStore } from '../state/uiStore';

/** Le correcteur travaille seulement si son panneau est affiché (comme le panneau ASS). */
export function useGrammarActive(): boolean {
  return useUiStore((s) => s.visiblePanels.includes('grammar'));
}

const ANALYSIS_DELAY_MS = 500;
const LIVE_DELAY_MS = 350;

/**
 * Analyse tout le script quand le panneau est affiché, puis seulement les lignes dont le texte,
 * la langue ou les réglages changent (le moteur garde aussi un cache par texte).
 */
export function useGrammarAnalysis(project: SubtitleProject | null, active: boolean): void {
  const settings = useUiStore((s) => s.grammarSettings);
  const settingsKey = `${settings.style}|${settings.oral}|${settings.typography}|${settings.ignoredRules.join(',')}`;
  const lastSettings = useRef(settingsKey);
  const run = useRef(0);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const onRescan = () => {
      useGrammarStore.setState({ byLine: {} });
      setRetry((n) => n + 1);
    };
    document.addEventListener('ms:grammar-rescan', onRescan);
    return () => document.removeEventListener('ms:grammar-rescan', onRescan);
  }, []);

  useEffect(() => {
    if (!active || !project) return;
    if (lastSettings.current !== settingsKey) {
      lastSettings.current = settingsKey;
      useGrammarStore.setState({ byLine: {} });
    }
    const id = ++run.current;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const store = useGrammarStore.getState();
      const keep = new Set<string>();
      const todo = new Map<string, { lineId: string; raw: string }[]>();
      const lines: Record<string, LineGrammar> = {};
      for (const line of project.lines) {
        const language = line.isComment ? null : lineLanguage(project, line);
        const known = store.byLine[line.id];
        if (known && known.text === line.text && known.language === language) {
          keep.add(line.id);
          continue;
        }
        if (!language || !line.text.trim()) {
          lines[line.id] = { text: line.text, language, issues: [] };
          continue;
        }
        const list = todo.get(language) ?? [];
        list.push({ lineId: line.id, raw: line.text });
        todo.set(language, list);
      }
      if (todo.size === 0) {
        if (Object.keys(lines).length || Object.keys(store.byLine).length !== keep.size)
          store.setResults(store.engine ?? 'languagetool', lines, keep);
        return;
      }
      store.setChecking(true);
      try {
        let engine = store.engine ?? 'languagetool';
        for (const [language, items] of todo) {
          const checkables = items.map((it) => toCheckable(it.raw));
          const res = await checkTexts(
            language,
            checkables.map((c) => c.text),
            useUiStore.getState().grammarSettings,
            controller.signal,
          );
          if (language !== 'ru') engine = res.engine;
          items.forEach((it, i) => {
            lines[it.lineId] = {
              text: it.raw,
              language,
              issues: toIssues(it.raw, checkables[i], res.results[i] ?? []),
            };
          });
        }
        if (id !== run.current) return;
        useGrammarStore.getState().setResults(engine, lines, keep);
        useGrammarStore.getState().setChecking(false, false);
      } catch {
        if (id !== run.current || controller.signal.aborted) return;
        useGrammarStore.getState().setChecking(false, true);
      }
    }, ANALYSIS_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
      useGrammarStore.getState().setChecking(false);
    };
  }, [project, active, settingsKey, retry]);

  // Un autre fichier : on repart de zéro.
  const fileKey = project?.id;
  useEffect(() => () => useGrammarStore.getState().reset(), [fileKey]);
}

/** Détections affichées par ligne (réglages, dictionnaires et « ignorer » appliqués). */
export function useFilteredIssues(
  project: SubtitleProject | null,
  active: boolean,
): Record<string, GrammarIssue[]> {
  const byLine = useGrammarStore((s) => s.byLine);
  const ignoredWords = useGrammarStore((s) => s.ignoredWords);
  const ignoredHere = useGrammarStore((s) => s.ignoredHere);
  const settings = useUiStore((s) => s.grammarSettings);
  const words = useMemo(() => projectWords(project), [project]);
  return useMemo(() => {
    const out: Record<string, GrammarIssue[]> = {};
    if (!active || !project) return out;
    for (const line of project.lines) {
      const g = byLine[line.id];
      if (!g || g.text !== line.text || !g.language) continue;
      const issues = filterIssues(line.id, g.issues, {
        settings,
        projectWords: words,
        ignoredWords,
        ignoredHere,
        language: g.language,
      });
      if (issues.length) out[line.id] = issues;
    }
    return out;
  }, [active, project, byLine, ignoredWords, ignoredHere, settings, words]);
}

/** Détections du texte en cours de frappe dans « Ligne en cours ». */
export function useLiveGrammar(
  project: SubtitleProject | null,
  lineId: string,
  text: string,
  enabled: boolean,
): GrammarIssue[] {
  const settings = useUiStore((s) => s.grammarSettings);
  const ignoredWords = useGrammarStore((s) => s.ignoredWords);
  const ignoredHere = useGrammarStore((s) => s.ignoredHere);
  const stored = useGrammarStore((s) => s.byLine[lineId]);
  const [live, setLive] = useState<{ text: string; issues: GrammarIssue[] } | null>(null);
  const line = project?.lines.find((l) => l.id === lineId) ?? null;
  const language = project && line ? (line.isComment ? null : lineLanguage(project, line)) : null;
  const words = useMemo(() => projectWords(project), [project]);

  useEffect(() => {
    if (!enabled || !language || !text.trim()) return;
    if (stored && stored.text === text && stored.language === language) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const checkable = toCheckable(text);
      checkTexts(
        language,
        [checkable.text],
        useUiStore.getState().grammarSettings,
        controller.signal,
      )
        .then((res) => setLive({ text, issues: toIssues(text, checkable, res.results[0] ?? []) }))
        .catch(() => undefined);
    }, LIVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, language, text, stored, settings]);

  return useMemo(() => {
    if (!enabled || !language) return [];
    const raw =
      stored && stored.text === text && stored.language === language
        ? stored.issues
        : live && live.text === text
          ? live.issues
          : null;
    if (!raw) return [];
    return filterIssues(lineId, raw, {
      settings,
      projectWords: words,
      ignoredWords,
      ignoredHere,
      language,
    });
  }, [enabled, language, stored, live, text, lineId, settings, words, ignoredWords, ignoredHere]);
}
