import { useEffect, useMemo, useState } from 'react';
import type { SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import type { LineHistoryChange } from '../../hooks/useRealtimeProject';
import { useUiStore } from '../../state/uiStore';
import { useT } from '../../lib/i18n';

interface Props {
  open: boolean;
  mode: 'find' | 'replace';
  project: SubtitleProject | null;
  selectedLineIds: string[];
  updateLine: (
    lineId: string,
    changes: Partial<SubtitleLine>,
    historyChange?: LineHistoryChange,
  ) => void;
  onSelectLine: (lineId: string) => void;
  onClose: () => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Ctrl+F (find) / Ctrl+R (replace) — voir docs/CAHIER_DES_CHARGES.md §5.15.
export function FindReplaceModal({
  open,
  mode,
  project,
  selectedLineIds,
  updateLine,
  onSelectLine,
  onClose,
}: Props) {
  const t = useT();
  // Derniers termes utilisés, liés au compte utilisateur (§9, Ajouté 13/09/2026, sur demande) —
  // voir state/uiStore.ts et lib/preferences.ts. `query`/`replacement` restent un état local
  // (pré-rempli depuis le store à l'ouverture, ci-dessous) plutôt que directement le store, pour
  // ne mémoriser que les termes réellement recherchés/remplacés (setFindLast, plus bas) et non
  // chaque frappe au clavier.
  const findLastQuery = useUiStore((s) => s.findLastQuery);
  const findLastReplacement = useUiStore((s) => s.findLastReplacement);
  const setFindLast = useUiStore((s) => s.setFindLast);
  const [query, setQuery] = useState(findLastQuery);
  const [replacement, setReplacement] = useState(findLastReplacement);
  const [matchCase, setMatchCase] = useState(false);
  const [selectionOnly, setSelectionOnly] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStatus(null);
      setCursor(-1);
      setQuery(findLastQuery);
      setReplacement(findLastReplacement);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode]);

  const matches = useMemo(() => {
    if (!project || !query) return [] as SubtitleLine[];
    const ordered = [...project.lines].sort((a, b) => a.startMs - b.startMs);
    const scoped = selectionOnly ? ordered.filter((l) => selectedLineIds.includes(l.id)) : ordered;
    const needle = matchCase ? query : query.toLowerCase();
    return scoped.filter((l) => (matchCase ? l.text : l.text.toLowerCase()).includes(needle));
  }, [project, query, matchCase, selectionOnly, selectedLineIds]);

  if (!open) return null;

  function findNext() {
    setFindLast(query, replacement);
    if (matches.length === 0) {
      setStatus(t('findReplace.status.noMatch'));
      return;
    }
    const next = (cursor + 1) % matches.length;
    setCursor(next);
    onSelectLine(matches[next].id);
    setStatus(
      t('findReplace.status.foundAt', {
        index: matches[next].index,
        current: next + 1,
        total: matches.length,
      }),
    );
  }

  function replaceOnce() {
    setFindLast(query, replacement);
    if (matches.length === 0 || !query) {
      setStatus(t('findReplace.status.noMatch'));
      return;
    }
    const index = cursor >= 0 && cursor < matches.length ? cursor : 0;
    const line = matches[index];
    const re = new RegExp(escapeRegExp(query), matchCase ? '' : 'i');
    const nextText = line.text.replace(re, replacement);
    if (nextText !== line.text) {
      updateLine(
        line.id,
        { text: nextText },
        {
          field: 'text',
          before: line.text,
          after: nextText,
          note: t('findReplace.history.replaceOnce', { query, replacement }),
        },
      );
      setStatus(t('findReplace.status.replacedInLine', { index: line.index }));
    } else {
      setStatus(t('findReplace.status.noMatchInLine', { index: line.index }));
    }
    const next = (index + 1) % matches.length;
    setCursor(next);
    onSelectLine(matches[next].id);
  }

  function replaceAll() {
    setFindLast(query, replacement);
    if (!query) return;
    const re = new RegExp(escapeRegExp(query), matchCase ? 'g' : 'gi');
    let count = 0;
    for (const line of matches) {
      re.lastIndex = 0;
      if (!re.test(line.text)) continue;
      re.lastIndex = 0;
      const nextText = line.text.replace(re, replacement);
      if (nextText !== line.text) {
        updateLine(
          line.id,
          { text: nextText },
          {
            field: 'text',
            before: line.text,
            after: nextText,
            note: t('findReplace.history.replaceAll', { query, replacement }),
          },
        );
        count += 1;
      }
    }
    setStatus(t('findReplace.status.linesModified', { count }));
  }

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
        style={{ padding: 16, width: 360 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>
          {mode === 'find' ? t('findReplace.title.find') : t('findReplace.title.replace')}
        </h3>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('findReplace.queryPlaceholder')}
          style={{ width: '100%', marginBottom: 8 }}
        />
        {mode === 'replace' && (
          <input
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            placeholder={t('findReplace.replacementPlaceholder')}
            style={{ width: '100%', marginBottom: 8 }}
          />
        )}
        <div
          style={{
            display: 'flex',
            gap: 12,
            fontSize: 12,
            marginBottom: 8,
            color: 'var(--ms-text-muted)',
          }}
        >
          <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={matchCase}
              onChange={(e) => setMatchCase(e.target.checked)}
            />{' '}
            {t('findReplace.matchCase')}
          </label>
          <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={selectionOnly}
              onChange={(e) => setSelectionOnly(e.target.checked)}
            />{' '}
            {t('findReplace.selectionOnly')}
          </label>
        </div>
        {status && (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', margin: '0 0 8px' }}>{status}</p>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={findNext}>{t('findReplace.next')}</button>
          {mode === 'replace' && <button onClick={replaceOnce}>{t('findReplace.replace')}</button>}
          {mode === 'replace' && (
            <button onClick={replaceAll}>{t('findReplace.replaceAll')}</button>
          )}
          <button onClick={onClose}>{t('findReplace.close')}</button>
        </div>
      </div>
    </div>
  );
}
