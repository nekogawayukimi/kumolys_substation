import { useState } from 'react';
import type {
  FrenchCorrectionOptions,
  HistoryEntry,
  SubtitleLine,
  SubtitleProject,
} from '@kumolys/subtitle-core';
import { applyFrenchCorrections } from '@kumolys/subtitle-core';
import { generateId } from '../../lib/ids';
import { t, useT } from '../../lib/i18n';
import type { StringKey } from '../../lib/i18n';

interface Props {
  open: boolean;
  project: SubtitleProject | null;
  selectedLineIds: string[];
  author: string;
  updateLines: (lines: SubtitleLine[]) => void;
  onClose: () => void;
}

// Toutes décochées par défaut (Corrigé 13/09/2026, sur demande) : chaque correction est un choix
// explicite de l'utilisateur, pas un comportement appliqué par défaut.
const DEFAULT_OPTIONS: FrenchCorrectionOptions = {
  frenchQuotes: false,
  ellipsisToThreeDots: false,
  trimSpacesAroundLineBreak: false,
  collapseDoublePunctuation: false,
  spaceBeforeExclamationQuestion: false,
};

const OPTION_FIELDS: Array<{
  key: keyof FrenchCorrectionOptions;
  labelKey: StringKey;
  hintKey: StringKey;
}> = [
  {
    key: 'frenchQuotes',
    labelKey: 'frenchCorrections.option.frenchQuotes.label',
    hintKey: 'frenchCorrections.option.frenchQuotes.hint',
  },
  {
    key: 'ellipsisToThreeDots',
    labelKey: 'frenchCorrections.option.ellipsisToThreeDots.label',
    hintKey: 'frenchCorrections.option.ellipsisToThreeDots.hint',
  },
  {
    key: 'trimSpacesAroundLineBreak',
    labelKey: 'frenchCorrections.option.trimSpacesAroundLineBreak.label',
    hintKey: 'frenchCorrections.option.trimSpacesAroundLineBreak.hint',
  },
  {
    key: 'collapseDoublePunctuation',
    labelKey: 'frenchCorrections.option.collapseDoublePunctuation.label',
    hintKey: 'frenchCorrections.option.collapseDoublePunctuation.hint',
  },
  {
    key: 'spaceBeforeExclamationQuestion',
    labelKey: 'frenchCorrections.option.spaceBeforeExclamationQuestion.label',
    hintKey: 'frenchCorrections.option.spaceBeforeExclamationQuestion.hint',
  },
];

/**
 * Menu Boîte à outils → « Syntaxe française et corrections CPS... » (§5.16) : applique, aux
 * lignes sélectionnées, le sous-ensemble de corrections typographiques françaises coché ci-dessous
 * — voir `applyFrenchCorrections` dans packages/shared/src/assTags.ts pour le détail de chaque
 * correction (nommé « ...corrections CPS » sur demande, bien que les corrections elles-mêmes
 * portent sur la typographie/ponctuation, pas directement sur le calcul du CPS §5.11).
 */
export function FrenchCorrectionsModal({
  open,
  project,
  selectedLineIds,
  author,
  updateLines,
  onClose,
}: Props) {
  const tr = useT();
  const [options, setOptions] = useState<FrenchCorrectionOptions>(DEFAULT_OPTIONS);
  const [status, setStatus] = useState<string | null>(null);

  if (!open) return null;

  function toggle(key: keyof FrenchCorrectionOptions) {
    setOptions((current) => ({ ...current, [key]: !current[key] }));
    setStatus(null);
  }

  function apply() {
    if (!project || selectedLineIds.length === 0) return;
    const targets = new Set(selectedLineIds);
    let changedCount = 0;
    const next = project.lines.map((l) => {
      if (!targets.has(l.id)) return l;
      const nextText = applyFrenchCorrections(l.text, l.actor, options);
      if (nextText === l.text) return l;
      changedCount += 1;
      const entry: HistoryEntry = {
        id: generateId(),
        timestamp: new Date().toISOString(),
        author,
        field: 'text',
        before: l.text,
        after: nextText,
        note: t('frenchCorrections.history.note'),
      };
      return { ...l, text: nextText, history: [...l.history, entry] };
    });
    if (changedCount > 0) updateLines(next);
    setStatus(
      changedCount > 0
        ? tr('frenchCorrections.status.changed', { count: changedCount })
        : tr('frenchCorrections.status.unchanged'),
    );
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
        style={{ padding: 16, width: 420 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{tr('frenchCorrections.title')}</h3>
        {selectedLineIds.length === 0 ? (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
            {tr('frenchCorrections.noSelection')}
          </p>
        ) : (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', marginTop: 0 }}>
            {tr('frenchCorrections.appliedToCount', { count: selectedLineIds.length })}
          </p>
        )}
        <div style={{ display: 'grid', gap: 10, fontSize: 12, margin: '8px 0 16px' }}>
          {OPTION_FIELDS.map((field) => (
            <label key={field.key} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={options[field.key]}
                onChange={() => toggle(field.key)}
                style={{ marginTop: 2 }}
              />
              <span>
                <span style={{ display: 'block' }}>{tr(field.labelKey)}</span>
                <span style={{ display: 'block', color: 'var(--ms-text-muted)' }}>
                  {tr(field.hintKey)}
                </span>
              </span>
            </label>
          ))}
        </div>
        {status && (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', margin: '0 0 8px' }}>{status}</p>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose}>{tr('common.close')}</button>
          <button onClick={apply} disabled={!project || selectedLineIds.length === 0}>
            {tr('frenchCorrections.apply')}
          </button>
        </div>
      </div>
    </div>
  );
}
