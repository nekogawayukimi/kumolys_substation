import { useEffect, useState } from 'react';
import type { HistoryEntry, SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import { SUPPORTED_LANGUAGES, getLanguage } from '../../lib/language';
import {
  tokenizeLineForSpellcheck,
  checkSpelling,
  replaceWholeWordOutsideTags,
} from '../../lib/spellcheck';
import { generateId } from '../../lib/ids';
import { t, useT } from '../../lib/i18n';

interface Props {
  open: boolean;
  project: SubtitleProject | null;
  author: string;
  updateLines: (lines: SubtitleLine[]) => void;
  onSelectLine: (lineId: string) => void;
  onClose: () => void;
}

interface RecapEntry {
  word: string;
  lineIds: string[];
  suggestions: string[];
}

/**
 * Menu Boîte à outils → « Vérifier l'orthographe » (§5.16) : parcourt TOUTES les lignes du
 * projet (pas seulement la sélection — contrairement aux autres entrées de ce menu, une
 * vérification orthographique porte naturellement sur le script entier, comme le vérificateur
 * d'Aegisub), en ignorant les balises ASS, et présente un récapitulatif des mots inconnus du
 * dictionnaire avec des suggestions cliquables (remplacement mot entier sur toutes les lignes où
 * il apparaît). Le correcteur tourne côté serveur (apps/server/src/routes/spellcheck.ts, via
 * `nspell` + un dictionnaire Hunspell par langue) : français/anglais/russe/espagnol câblés
 * (Ajouté 14/09/2026 pour ces trois derniers, sur demande) — le japonais reste hors de portée de
 * cette architecture (voir apps/server/src/lib/spellcheck.ts pour le détail).
 */
export function SpellcheckModal({
  open,
  project,
  author,
  updateLines,
  onSelectLine,
  onClose,
}: Props) {
  const tr = useT();
  const [language, setLanguage] = useState(getLanguage());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [results, setResults] = useState<RecapEntry[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  async function runScan() {
    if (!project) return;
    setLoading(true);
    setError(null);
    setStatus(null);
    try {
      const wordLines = new Map<string, Set<string>>();
      for (const line of project.lines) {
        if (line.isComment) continue;
        for (const word of tokenizeLineForSpellcheck(line.text, language)) {
          if (!wordLines.has(word)) wordLines.set(word, new Set());
          wordLines.get(word)!.add(line.id);
        }
      }
      const uniqueWords = [...wordLines.keys()];
      if (uniqueWords.length === 0) {
        setSupported(true);
        setResults([]);
        return;
      }
      const response = await checkSpelling(language, uniqueWords);
      setSupported(response.supported);
      const entries: RecapEntry[] = response.results
        .filter((r) => !r.correct)
        .map((r) => ({
          word: r.word,
          suggestions: r.suggestions,
          lineIds: [...(wordLines.get(r.word) ?? [])],
        }))
        .sort((a, b) => b.lineIds.length - a.lineIds.length || a.word.localeCompare(b.word));
      setResults(entries);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setLanguage(getLanguage());
      setResults([]);
      setError(null);
      setStatus(null);
      setSupported(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && project) void runScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, language]);

  if (!open) return null;

  function ignoreWord(word: string) {
    setResults((current) => current.filter((r) => r.word !== word));
  }

  function applySuggestion(entry: RecapEntry, suggestion: string) {
    if (!project) return;
    const targets = new Set(entry.lineIds);
    const next = project.lines.map((l) => {
      if (!targets.has(l.id)) return l;
      const nextText = replaceWholeWordOutsideTags(l.text, entry.word, suggestion);
      if (nextText === l.text) return l;
      const historyEntry: HistoryEntry = {
        id: generateId(),
        timestamp: new Date().toISOString(),
        author,
        field: 'text',
        before: l.text,
        after: nextText,
        note: t('spellcheck.history.note', { word: entry.word, suggestion }),
      };
      return { ...l, text: nextText, history: [...l.history, historyEntry] };
    });
    updateLines(next);
    setResults((current) => current.filter((r) => r.word !== entry.word));
    setStatus(tr('spellcheck.status.replaced', { word: entry.word, suggestion }));
  }

  const lineIndexById = new Map((project?.lines ?? []).map((l) => [l.id, l.index]));

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 40,
      }}
      onClick={onClose}
    >
      <div
        className="ms-panel"
        style={{
          padding: 16,
          width: 560,
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{tr('spellcheck.title')}</h3>
        <div
          style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, marginBottom: 8 }}
        >
          <span>{tr('spellcheck.languageLabel')}</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
          <button onClick={runScan} disabled={loading || !project} style={{ marginLeft: 'auto' }}>
            {loading ? tr('spellcheck.scanning') : tr('spellcheck.rescan')}
          </button>
        </div>

        {error && <p style={{ fontSize: 12, color: 'var(--ms-error)' }}>{error}</p>}
        {supported === false && (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
            {tr('spellcheck.unsupportedLanguage')}
          </p>
        )}
        {status && <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>{status}</p>}

        <div style={{ overflowY: 'auto', flex: 1, minHeight: 120 }}>
          {!loading && supported && results.length === 0 && (
            <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
              {tr('spellcheck.noIssues')}
            </p>
          )}
          {results.map((entry) => (
            <div
              key={entry.word}
              style={{ borderBottom: '1px solid var(--ms-border)', padding: '8px 0', fontSize: 12 }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <strong>{entry.word}</strong>
                <span style={{ color: 'var(--ms-text-muted)' }}>
                  {tr('spellcheck.occurrenceCount', { count: entry.lineIds.length })}{' '}
                  {entry.lineIds.map((id, i) => (
                    <span key={id}>
                      {i > 0 && ', '}
                      <a
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          onSelectLine(id);
                        }}
                      >
                        {lineIndexById.get(id) ?? '?'}
                      </a>
                    </span>
                  ))}
                </span>
                <button onClick={() => ignoreWord(entry.word)} style={{ marginLeft: 'auto' }}>
                  {tr('spellcheck.ignore')}
                </button>
              </div>
              {entry.suggestions.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  {entry.suggestions.map((s) => (
                    <button key={s} onClick={() => applySuggestion(entry, s)}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button onClick={onClose}>{tr('common.close')}</button>
        </div>
      </div>
    </div>
  );
}
