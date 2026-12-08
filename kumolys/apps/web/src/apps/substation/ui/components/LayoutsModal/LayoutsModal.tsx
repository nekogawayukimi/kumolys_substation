import { useEffect, useState } from 'react';
import { SAVED_LAYOUTS_MAX, useUiStore } from '../../state/uiStore';
import { useT } from '../../lib/i18n';
import { applyLayout } from '../../layout/EditorLayout';

/**
 * Fenêtre « Dispositions » (Affichage › Disposition › Enregistrer / Gérer, Kumolys 1.1) :
 * enregistre la disposition actuelle sous un nom, puis l'applique, la renomme, la remplace ou la
 * supprime. Les dispositions suivent le compte (préférences de Substation).
 */
export function LayoutsModal() {
  const t = useT();
  const open = useUiStore((s) => s.layoutsModalOpen);
  const setOpen = useUiStore((s) => s.setLayoutsModalOpen);
  const saved = useUiStore((s) => s.savedLayouts);
  const setSaved = useUiStore((s) => s.setSavedLayouts);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ index: number; value: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setRenaming(null);
  }, [open]);

  if (!open) return null;
  const close = () => setOpen(false);
  const trimmed = name.trim();
  const full = saved.length >= SAVED_LAYOUTS_MAX && !saved.some((l) => l.name === trimmed);

  function saveCurrent() {
    if (!trimmed || full) return;
    const state = useUiStore.getState();
    const layout = state.editorLayout;
    if (!layout) return;
    const exists = saved.findIndex((l) => l.name === trimmed);
    const next =
      exists >= 0
        ? saved.map((l, i) => (i === exists ? { name: trimmed, layout } : l))
        : [...saved, { name: trimmed, layout }];
    setSaved(next);
    state.setEditorLayout(layout, `user:${trimmed}`, false);
    setName('');
  }

  function rename(index: number, value: string) {
    const v = value.trim();
    if (!v || saved.some((l, i) => i !== index && l.name === v)) return;
    const old = saved[index];
    if (!old) return;
    setSaved(saved.map((l, i) => (i === index ? { ...l, name: v } : l)));
    const state = useUiStore.getState();
    if (state.editorLayoutSource === `user:${old.name}`) {
      state.setEditorLayout(state.editorLayout, `user:${v}`);
    }
    setRenaming(null);
  }

  function remove(index: number) {
    setSaved(saved.filter((_, i) => i !== index));
  }

  function replace(index: number) {
    const layout = useUiStore.getState().editorLayout;
    if (!layout) return;
    setSaved(saved.map((l, i) => (i === index ? { ...l, layout } : l)));
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= saved.length) return;
    const next = saved.slice();
    const [item] = next.splice(index, 1);
    if (item) next.splice(target, 0, item);
    setSaved(next);
  }

  return (
    <div className="ms-modal-backdrop" onClick={close}>
      <div
        className="ms-panel ms-layouts-modal"
        role="dialog"
        aria-label={t('layout.modal.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <h3 style={{ marginTop: 0 }}>{t('layout.modal.title')}</h3>
        <p className="ms-layouts-modal__hint">{t('layout.modal.hint')}</p>
        <form
          className="ms-layouts-modal__save"
          onSubmit={(e) => {
            e.preventDefault();
            saveCurrent();
          }}
        >
          <input
            autoFocus
            value={name}
            maxLength={60}
            placeholder={t('layout.modal.namePlaceholder')}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" disabled={!trimmed || full}>
            {saved.some((l) => l.name === trimmed)
              ? t('layout.modal.replaceButton')
              : t('layout.modal.saveButton')}
          </button>
        </form>
        {full && <p className="ms-layouts-modal__hint">{t('layout.modal.full')}</p>}
        {saved.length === 0 ? (
          <p className="ms-layouts-modal__empty">{t('layout.modal.empty')}</p>
        ) : (
          <ul className="ms-layouts-modal__list">
            {saved.map((l, i) => (
              <li key={l.name}>
                {renaming?.index === i ? (
                  <input
                    autoFocus
                    value={renaming.value}
                    maxLength={60}
                    onChange={(e) => setRenaming({ index: i, value: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') rename(i, renaming.value);
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setRenaming(null);
                      }
                    }}
                    onBlur={() => rename(i, renaming.value)}
                  />
                ) : (
                  <span className="ms-layouts-modal__name">{l.name}</span>
                )}
                {i < 5 && <kbd>{`Alt+${i + 5}`}</kbd>}
                <button
                  type="button"
                  onClick={() => {
                    applyLayout(`user:${l.name}`);
                    close();
                  }}
                >
                  {t('layout.modal.apply')}
                </button>
                <button type="button" onClick={() => replace(i)}>
                  {t('layout.modal.update')}
                </button>
                <button type="button" onClick={() => setRenaming({ index: i, value: l.name })}>
                  {t('layout.modal.rename')}
                </button>
                <button
                  type="button"
                  aria-label={t('layout.modal.moveUp')}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={t('layout.modal.moveDown')}
                  disabled={i === saved.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button type="button" onClick={() => remove(i)}>
                  {t('layout.modal.delete')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" onClick={close}>
            {t('layout.modal.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
