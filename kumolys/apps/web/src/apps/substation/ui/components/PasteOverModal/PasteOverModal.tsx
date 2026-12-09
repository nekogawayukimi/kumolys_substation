import { useState } from 'react';
import { PASTE_OVER_FIELDS } from '../../lib/lineCommands';
import type { PasteOverField } from '../../lib/lineCommands';
import type { PendingPasteOver } from '../../hooks/useLineCommands';
import { useT } from '../../lib/i18n';
import type { StringKey } from '../../lib/i18n';

const STORAGE_KEY = 'substation.pasteOverFields';
const DEFAULT_FIELDS: PasteOverField[] = ['startMs', 'endMs', 'text'];

const LABELS: Record<PasteOverField, StringKey> = {
  isComment: 'lineCommands.pasteOver.field.comment',
  layer: 'lineCommands.pasteOver.field.layer',
  startMs: 'lineCommands.pasteOver.field.start',
  endMs: 'lineCommands.pasteOver.field.end',
  styleId: 'lineCommands.pasteOver.field.style',
  actor: 'lineCommands.pasteOver.field.actor',
  marginL: 'lineCommands.pasteOver.field.marginL',
  marginR: 'lineCommands.pasteOver.field.marginR',
  marginV: 'lineCommands.pasteOver.field.marginV',
  effect: 'lineCommands.pasteOver.field.effect',
  text: 'lineCommands.pasteOver.field.text',
};

function loadFields(): Set<PasteOverField> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown;
    if (Array.isArray(raw))
      return new Set(
        raw.filter((x): x is PasteOverField => PASTE_OVER_FIELDS.includes(x as PasteOverField)),
      );
  } catch {
    // Réglage illisible : valeurs par défaut.
  }
  return new Set(DEFAULT_FIELDS);
}

/** « Coller par-dessus » (Aegisub Ctrl+Maj+V) : choix des champs remplacés. */
export function PasteOverModal({
  pending,
  onConfirm,
  onCancel,
}: {
  pending: PendingPasteOver;
  onConfirm: (fields: ReadonlySet<PasteOverField>) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [fields, setFields] = useState<Set<PasteOverField>>(loadFields);

  function toggle(f: PasteOverField) {
    setFields((prev) => {
      const next = new Set(prev);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  }
  function confirm() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...fields]));
    } catch {
      // Stockage indisponible : le choix vaut pour cette fois.
    }
    onConfirm(fields);
  }

  const count = pending.lines.length;
  return (
    <div className="ms-modal-backdrop" onClick={onCancel}>
      <div
        className="ms-panel ms-paste-over"
        role="dialog"
        aria-label={t('lineCommands.pasteOver.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter') {
            e.preventDefault();
            confirm();
          }
        }}
      >
        <h3 style={{ marginTop: 0 }}>{t('lineCommands.pasteOver.title')}</h3>
        <p className="ms-paste-over__hint">
          {t('lineCommands.pasteOver.hint', { count, line: pending.firstIndex })}
        </p>
        <div className="ms-paste-over__fields">
          {PASTE_OVER_FIELDS.map((f) => (
            <label key={f}>
              <input type="checkbox" checked={fields.has(f)} onChange={() => toggle(f)} />
              {t(LABELS[f])}
            </label>
          ))}
        </div>
        <div className="ms-paste-over__actions">
          <button type="button" onClick={() => setFields(new Set(PASTE_OVER_FIELDS))}>
            {t('lineCommands.pasteOver.all')}
          </button>
          <button type="button" onClick={() => setFields(new Set())}>
            {t('lineCommands.pasteOver.none')}
          </button>
          <button type="button" onClick={() => setFields(new Set(['startMs', 'endMs']))}>
            {t('lineCommands.pasteOver.times')}
          </button>
          <button type="button" onClick={() => setFields(new Set(['text']))}>
            {t('lineCommands.pasteOver.textOnly')}
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onCancel}>
            {t('lineCommands.pasteOver.cancel')}
          </button>
          <button
            type="button"
            className="ms-paste-over__ok"
            autoFocus
            disabled={fields.size === 0}
            onClick={confirm}
          >
            {t('lineCommands.pasteOver.paste')}
          </button>
        </div>
        <p className="ms-paste-over__note">{t('lineCommands.pasteOver.remembered')}</p>
      </div>
    </div>
  );
}
