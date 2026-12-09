import { useEffect, useMemo } from 'react';
import type { HistoryEntry, SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import {
  GRAMMAR_KINDS,
  GRAMMAR_LANGUAGES,
  INFO_LANGUAGE,
  applyReplacements,
  issueKey,
  projectLanguage,
  toCheckable,
  type GrammarIssue,
  type GrammarKind,
} from '../../lib/grammar';
import { generateId } from '../../lib/ids';
import { useT } from '../../lib/i18n';
import { useGrammarStore } from '../../state/grammarStore';
import { useUiStore } from '../../state/uiStore';
import { GrammarHighlight } from './GrammarHighlight';
import { useGrammarActions } from './context';
import './grammar.css';

interface Props {
  project: SubtitleProject | null;
  issuesByLine: Record<string, GrammarIssue[]>;
  selectedLineIds: string[];
  onSelectLine: (lineId: string) => void;
  updateLines: (lines: SubtitleLine[]) => void;
  updateScriptInfo: (info: SubtitleProject['scriptInfo']) => void;
  author: string;
}

interface Entry {
  line: SubtitleLine;
  issue: GrammarIssue;
  index: number;
}

/**
 * « Sûre » : une seule suggestion, en grammaire ou en typographie. Le style
 * reste un choix d'auteur, et l'orthographe n'est jamais corrigée en lot :
 * un nom propre inconnu (« Kitakami ») recevrait la seule suggestion du
 * dictionnaire (« Kathakali »).
 */
function isSafe(issue: GrammarIssue): boolean {
  return (
    (issue.kind === 'grammar' || issue.kind === 'typography') && issue.replacements.length === 1
  );
}

/** Extrait de la ligne autour de la détection, avec la partie soulignée. */
function Context({ line, issue }: { line: SubtitleLine; issue: GrammarIssue }) {
  return (
    <div className="ms-gr-item__ctx" title={toCheckable(line.text).text}>
      <GrammarHighlight text={line.text} issues={[issue]} />
    </div>
  );
}

/**
 * Panneau « Correcteur » (maquette 2) : il active le correcteur. Détections de tout le script
 * (ou de la sélection) par famille, explication de la règle, correction ligne par ligne ou en
 * lot. Chaque correction passe par la co-édition et s'annule avec Ctrl+Z.
 */
export function GrammarPanel({
  project,
  issuesByLine,
  selectedLineIds,
  onSelectLine,
  updateLines,
  updateScriptInfo,
  author,
}: Props) {
  const t = useT();
  const actions = useGrammarActions();
  const engine = useGrammarStore((s) => s.engine);
  const checking = useGrammarStore((s) => s.checking);
  const failed = useGrammarStore((s) => s.failed);
  const kindFilter = useGrammarStore((s) => s.kindFilter);
  const scope = useGrammarStore((s) => s.scope);
  const current = useGrammarStore((s) => s.current);
  const settings = useUiStore((s) => s.grammarSettings);

  const all = useMemo(() => {
    const out: Entry[] = [];
    if (!project) return out;
    const selected = new Set(selectedLineIds);
    for (const line of project.lines) {
      if (scope === 'selection' && !selected.has(line.id)) continue;
      (issuesByLine[line.id] ?? []).forEach((issue, index) => out.push({ line, issue, index }));
    }
    return out;
  }, [project, issuesByLine, scope, selectedLineIds]);
  const counts = useMemo(() => {
    const c: Record<GrammarKind, number> = { spelling: 0, grammar: 0, typography: 0, style: 0 };
    for (const e of all) c[e.issue.kind] += 1;
    return c;
  }, [all]);
  const entries = kindFilter === 'all' ? all : all.filter((e) => e.issue.kind === kindFilter);
  const currentEntry =
    entries.find((e) => current && e.line.id === current.lineId && e.index === current.index) ??
    entries[0] ??
    null;

  // F7 : détection suivante (le raccourci affiche aussi le panneau s'il est caché).
  useEffect(() => {
    const onNext = () => {
      if (!entries.length) return;
      const at = currentEntry ? entries.indexOf(currentEntry) : -1;
      const next = entries[(at + 1) % entries.length];
      useGrammarStore.getState().setCurrent({ lineId: next.line.id, index: next.index });
      onSelectLine(next.line.id);
    };
    document.addEventListener('ms:grammar-next-in-panel', onNext);
    return () => document.removeEventListener('ms:grammar-next-in-panel', onNext);
  }, [entries, currentEntry, onSelectLine]);

  if (!project) return null;

  const select = (e: Entry) => {
    useGrammarStore.getState().setCurrent({ lineId: e.line.id, index: e.index });
    onSelectLine(e.line.id);
  };

  /** Applique des corrections (par ligne), avec une entrée d'historique par ligne modifiée. */
  const fix = (
    fixes: { lineId: string; issue: GrammarIssue; replacement: string }[],
    note: string,
  ) => {
    if (!actions.canWrite || fixes.length === 0) return;
    const byLine = new Map<string, typeof fixes>();
    for (const f of fixes) byLine.set(f.lineId, [...(byLine.get(f.lineId) ?? []), f]);
    const next = project.lines.map((l) => {
      const list = byLine.get(l.id);
      if (!list) return l;
      const text = applyReplacements(l.text, list, settings.typography);
      if (text === l.text) return l;
      const entry: HistoryEntry = {
        id: generateId(),
        timestamp: new Date().toISOString(),
        author,
        field: 'text',
        before: l.text,
        after: text,
        note,
      };
      return { ...l, text, history: [...l.history, entry] };
    });
    updateLines(next);
  };

  const fixOne = (e: Entry, replacement: string) =>
    fix(
      [{ lineId: e.line.id, issue: e.issue, replacement }],
      t('grammar.history.note', { before: e.issue.text, after: replacement }),
    );
  const fixLine = (line: SubtitleLine) =>
    fix(
      (issuesByLine[line.id] ?? [])
        .filter((i) => i.replacements.length > 0)
        .map((issue) => ({ lineId: line.id, issue, replacement: issue.replacements[0] })),
      t('grammar.history.line'),
    );
  const safe = entries.filter((e) => isSafe(e.issue));
  const fixAllSafe = () =>
    fix(
      safe.map((e) => ({
        lineId: e.line.id,
        issue: e.issue,
        replacement: e.issue.replacements[0],
      })),
      t('grammar.history.batch'),
    );

  const language = projectLanguage(project);
  const setLanguage = (code: string) =>
    updateScriptInfo({
      ...project.scriptInfo,
      rawExtra: { ...project.scriptInfo.rawExtra, [INFO_LANGUAGE]: code },
    });

  const currentLineFixed = currentEntry
    ? applyReplacements(
        currentEntry.line.text,
        (issuesByLine[currentEntry.line.id] ?? [])
          .filter((i) => i.replacements.length > 0)
          .map((issue) => ({ issue, replacement: issue.replacements[0] })),
        settings.typography,
      )
    : null;

  return (
    <div className="ms-gr-panel">
      <div className="ms-gr-toolbar">
        <button
          type="button"
          className={`ms-gr-chip${kindFilter === 'all' ? ' is-on' : ''}`}
          onClick={() => useGrammarStore.getState().setKindFilter('all')}
        >
          {t('grammar.filter.all', { count: all.length })}
        </button>
        {GRAMMAR_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className={`ms-gr-chip${kindFilter === k ? ' is-on' : ''}`}
            onClick={() => useGrammarStore.getState().setKindFilter(k)}
          >
            <i className={`ms-gr-dot ms-gr-dot--${k}`}>{counts[k]}</i>
            {t(`grammar.kind.${k}`)}
          </button>
        ))}
      </div>
      <div className="ms-gr-toolbar">
        <label>
          {t('grammar.language')}{' '}
          <select
            value={language}
            disabled={!actions.canWrite}
            onChange={(e) => setLanguage(e.target.value)}
          >
            {GRAMMAR_LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {t(`grammar.lang.${code}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('grammar.scope')}{' '}
          <select
            value={scope}
            onChange={(e) =>
              useGrammarStore.getState().setScope(e.target.value as 'all' | 'selection')
            }
          >
            <option value="all">{t('grammar.scope.all')}</option>
            <option value="selection">{t('grammar.scope.selection')}</option>
          </select>
        </label>
        <span className="ms-gr-toolbar__grow" />
        <button
          type="button"
          className="ms-gr-btn ms-gr-btn--primary"
          onClick={() => document.dispatchEvent(new CustomEvent('ms:grammar-rescan'))}
        >
          {t('grammar.rescan')}
        </button>
        <button
          type="button"
          className="ms-gr-btn"
          title={t('menu.tools.grammarSettings')}
          onClick={() => useUiStore.getState().setGrammarSettingsOpen(true)}
        >
          ⚙
        </button>
      </div>
      {checking && <div className="ms-gr-status">{t('grammar.checking')}</div>}
      {failed && <div className="ms-gr-status ms-gr-status--warn">{t('grammar.failed')}</div>}
      {engine === 'hunspell' && !failed && (
        <div className="ms-gr-status ms-gr-status--warn">{t('grammar.spellingOnly')}</div>
      )}
      <div className="ms-gr-body">
        <div className="ms-gr-list">
          {entries.length === 0 && !checking && (
            <div className="ms-gr-empty">{t('grammar.noIssues')}</div>
          )}
          {entries.map((e) => {
            const isCurrent = e === currentEntry;
            return (
              <div
                key={`${e.line.id}-${e.index}`}
                className={`ms-gr-item${isCurrent ? ' is-current' : ''}`}
                onClick={() => select(e)}
              >
                <div className="ms-gr-item__top">
                  <span>
                    {t('grammar.item.line', { n: e.line.index })}
                    {e.line.actor ? ` · ${e.line.actor}` : ''} · {t(`grammar.kind.${e.issue.kind}`)}
                  </span>
                </div>
                <Context line={e.line} issue={e.issue} />
                {e.issue.replacements.slice(0, 2).map((r, i) => (
                  <button
                    key={r}
                    type="button"
                    className={`ms-gr-btn${i === 0 ? ' ms-gr-btn--primary' : ''}`}
                    disabled={!actions.canWrite}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      fixOne(e, r);
                    }}
                  >
                    → {r || t('grammar.deleteSuggestion')}
                  </button>
                ))}
                <button
                  type="button"
                  className="ms-gr-btn"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    useGrammarStore.getState().ignoreHere(issueKey(e.line.id, e.issue));
                  }}
                >
                  {t('grammar.ignoreHere')}
                </button>
              </div>
            );
          })}
        </div>
        {currentEntry && (
          <div className="ms-gr-detail">
            <div className="ms-gr-section">{t('grammar.explanation')}</div>
            <h3>
              <i className={`ms-gr-dot ms-gr-dot--${currentEntry.issue.kind}`}>&nbsp;</i>{' '}
              {currentEntry.issue.ruleDescription || t(`grammar.kind.${currentEntry.issue.kind}`)}
            </h3>
            <p>{currentEntry.issue.message || t('grammar.unknownWord')}</p>
            {currentEntry.issue.categoryName && (
              <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
                {t('grammar.category', { name: currentEntry.issue.categoryName })}
              </p>
            )}
            <div>
              {currentEntry.issue.kind === 'spelling' ? (
                <>
                  <button
                    type="button"
                    className="ms-gr-btn"
                    disabled={!actions.canWrite}
                    onClick={() => actions.addProjectWord(currentEntry.issue.text)}
                  >
                    {t('grammar.addToProject')}
                  </button>
                  <button
                    type="button"
                    className="ms-gr-btn"
                    onClick={() =>
                      useUiStore.getState().setGrammarSettings({
                        userWords: [...settings.userWords, currentEntry.issue.text],
                      })
                    }
                  >
                    {t('grammar.addToMine')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="ms-gr-btn"
                  onClick={() =>
                    useUiStore.getState().setGrammarSettings({
                      ignoredRules: [...settings.ignoredRules, currentEntry.issue.ruleId],
                    })
                  }
                >
                  {t('grammar.ignoreRule')}
                </button>
              )}
              {currentEntry.issue.url && (
                <a
                  className="ms-gr-btn"
                  href={currentEntry.issue.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {t('grammar.learnMore')}
                </a>
              )}
            </div>
            {currentLineFixed !== null && currentLineFixed !== currentEntry.line.text && (
              <>
                <div className="ms-gr-section">
                  {t('grammar.fixedLine', { n: currentEntry.line.index })}
                </div>
                <p className="ms-gr-fixed">{toCheckable(currentLineFixed).text}</p>
              </>
            )}
            <button
              type="button"
              className="ms-gr-btn ms-gr-btn--primary"
              disabled={!actions.canWrite || currentLineFixed === currentEntry.line.text}
              onClick={() => fixLine(currentEntry.line)}
            >
              {t('grammar.fixLine')}
            </button>
            <button
              type="button"
              className="ms-gr-btn"
              disabled={!actions.canWrite || safe.length === 0}
              onClick={fixAllSafe}
            >
              {t('grammar.fixAllSafe', { count: safe.length })}
            </button>
            <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', marginTop: 10 }}>
              {t('grammar.undoHint')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
