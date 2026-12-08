import { useEffect, useMemo, useRef, useState } from 'react';
import { useUiStore } from '../../state/uiStore';
import { useT } from '../../lib/i18n';
import { ACTIONS, AEGISUB_ALWAYS_ALIASES, CONTEXTS } from '../../shortcuts/actions';
import type { ShortcutAction, ShortcutContext } from '../../shortcuts/actions';
import { comboFromEvent, displayCombo } from '../../shortcuts/keys';
import type { KeyLabels } from '../../shortcuts/keys';
import {
  BUILTIN_PROFILES,
  builtinBindings,
  comboOrigin,
  exportAegisub,
  findConflict,
  importAegisub,
  isBuiltinProfile,
  profileBindings,
  type Bindings,
  type CustomShortcutProfile,
} from '../../shortcuts/profiles';
import { generateId } from '../../lib/ids';

type T = ReturnType<typeof useT>;

/** Libellé d'une action (les actions « Toujours » du pavé numérique reprennent celui de leur
 *  équivalent). */
export function actionLabel(t: T, action: ShortcutAction): string {
  const id = action.id.startsWith('substation/always/')
    ? (AEGISUB_ALWAYS_ALIASES[action.id] ?? action.id)
    : action.id;
  return t(`shortcuts.action.${id}` as Parameters<T>[0]);
}

export function keyLabels(t: T): KeyLabels {
  return {
    ctrl: t('shortcuts.key.ctrl'),
    alt: t('shortcuts.key.alt'),
    shift: t('shortcuts.key.shift'),
    space: t('shortcuts.key.space'),
    enter: t('shortcuts.key.enter'),
    keypad: t('shortcuts.key.keypad'),
    backspace: t('shortcuts.key.backspace'),
    delete: t('shortcuts.key.delete'),
  };
}

interface Capture {
  actionId: string;
  /** Combinaison remplacée (Modifier) ou `null` (Ajouter). */
  replacing: string | null;
  combo: string | null;
}

/**
 * Affichage › Raccourcis clavier (Kumolys 1.1, maquette 8 validée le 07/12/2026) : profils
 * (Substation = Moetomo + Aegisub, Aegisub strict, Moetomo strict, profils personnels),
 * contextes comme dans Aegisub, ajout d'un raccourci par saisie de la combinaison avec conflits
 * signalés, import et export du `hotkey.json` d'Aegisub. Tout suit le compte.
 */
export function ShortcutsModal() {
  const t = useT();
  const open = useUiStore((s) => s.shortcutsModalOpen);
  const setOpen = useUiStore((s) => s.setShortcutsModalOpen);
  const activeId = useUiStore((s) => s.activeShortcutProfile);
  const setActiveId = useUiStore((s) => s.setActiveShortcutProfile);
  const custom = useUiStore((s) => s.shortcutProfiles);
  const setCustom = useUiStore((s) => s.setShortcutProfiles);
  const [context, setContext] = useState<ShortcutContext>('audio');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<{ actionId: string; combo: string | null } | null>(null);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const bindings = useMemo(() => profileBindings(activeId, custom), [activeId, custom]);
  const labels = keyLabels(t);
  const show = (combo: string) => displayCombo(combo, labels);

  useEffect(() => {
    if (!open) return;
    setCapture(null);
    setNotice(null);
    setSelected(null);
  }, [open]);

  // Saisie de la combinaison.
  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setCapture(null);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return;
      e.preventDefault();
      e.stopPropagation();
      setCapture((c) => (c ? { ...c, combo } : c));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capture]);

  if (!open) return null;

  const profileName = (id: string) =>
    isBuiltinProfile(id)
      ? t(`shortcuts.profile.${id}` as Parameters<T>[0])
      : (custom.find((p) => p.id === id)?.name ?? id);

  /** Modifie le profil actif ; un profil intégré est d'abord copié en profil personnel. */
  function writeBindings(next: Bindings) {
    if (isBuiltinProfile(activeId)) {
      const copy: CustomShortcutProfile = {
        id: `p-${generateId()}`,
        name: t('shortcuts.profile.personalCopy', { name: profileName(activeId) }),
        bindings: next,
      };
      setCustom([...custom, copy]);
      setActiveId(copy.id);
      setNotice(t('shortcuts.notice.copied', { name: copy.name }));
      return;
    }
    setCustom(custom.map((p) => (p.id === activeId ? { ...p, bindings: next } : p)));
  }

  function duplicate() {
    const copy: CustomShortcutProfile = {
      id: `p-${generateId()}`,
      name: t('shortcuts.profile.copyOf', { name: profileName(activeId) }),
      bindings: { ...bindings },
    };
    setCustom([...custom, copy]);
    setActiveId(copy.id);
  }

  function renameProfile(name: string) {
    setRenaming(null);
    if (isBuiltinProfile(activeId) || !name.trim()) return;
    setCustom(custom.map((p) => (p.id === activeId ? { ...p, name: name.trim() } : p)));
  }

  function deleteProfile() {
    if (isBuiltinProfile(activeId)) return;
    setCustom(custom.filter((p) => p.id !== activeId));
    setActiveId('substation');
  }

  function resetDefaults() {
    if (isBuiltinProfile(activeId)) return;
    setCustom(
      custom.map((p) =>
        p.id === activeId ? { ...p, bindings: { ...builtinBindings('substation') } } : p,
      ),
    );
  }

  function removeSelected() {
    if (!selected?.combo) return;
    const next = { ...bindings };
    next[selected.actionId] = (next[selected.actionId] ?? []).filter((c) => c !== selected.combo);
    writeBindings(next);
    setSelected({ actionId: selected.actionId, combo: null });
  }

  function confirmCapture(replaceConflict: boolean) {
    if (!capture?.combo) return;
    const action = ACTIONS.find((x) => x.id === capture.actionId);
    if (!action) return;
    const next: Bindings = { ...bindings };
    const conflict = findConflict(next, capture.combo, action.context, action.id);
    if (conflict && !replaceConflict) return;
    if (conflict) next[conflict.id] = (next[conflict.id] ?? []).filter((c) => c !== capture.combo);
    const list = (next[action.id] ?? []).filter((c) => c !== capture.replacing);
    if (!list.includes(capture.combo)) list.push(capture.combo);
    next[action.id] = list;
    writeBindings(next);
    setSelected({ actionId: action.id, combo: capture.combo });
    setCapture(null);
  }

  async function onImport(file: File) {
    try {
      const { bindings: imported, imported: count } = importAegisub(JSON.parse(await file.text()));
      const profile: CustomShortcutProfile = {
        id: `p-${generateId()}`,
        name: t('shortcuts.profile.imported', { file: file.name }),
        bindings: imported,
      };
      setCustom([...custom, profile]);
      setActiveId(profile.id);
      setNotice(t('shortcuts.notice.imported', { count }));
    } catch {
      setNotice(t('shortcuts.notice.importFailed'));
    }
  }

  function onExport() {
    const json = JSON.stringify(exportAegisub(bindings), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hotkey.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const q = query.trim().toLowerCase();
  const rows = ACTIONS.filter((action) => {
    if (q) {
      const combos = (bindings[action.id] ?? []).map(show).join(' ').toLowerCase();
      return actionLabel(t, action).toLowerCase().includes(q) || combos.includes(q);
    }
    return action.context === context;
  });

  const captureAction = capture ? ACTIONS.find((x) => x.id === capture.actionId) : undefined;
  const captureConflict =
    capture?.combo && captureAction
      ? findConflict(bindings, capture.combo, captureAction.context, captureAction.id)
      : undefined;
  const captureAlready =
    capture?.combo && captureAction
      ? (bindings[captureAction.id] ?? []).includes(capture.combo) &&
        capture.combo !== capture.replacing
      : false;

  return (
    <div className="ms-modal-backdrop" onClick={() => !capture && setOpen(false)}>
      <div
        className="ms-panel ms-shortcuts"
        role="dialog"
        aria-label={t('shortcuts.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ms-shortcuts__head">
          <h3>{t('shortcuts.title')}</h3>
          <label className="ms-shortcuts__profile">
            <span>{t('shortcuts.profile.label')}</span>
            {renaming !== null ? (
              <input
                autoFocus
                value={renaming}
                maxLength={60}
                aria-label={t('shortcuts.profile.renamePrompt')}
                onChange={(e) => setRenaming(e.target.value)}
                onBlur={() => renameProfile(renaming)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') renameProfile(renaming);
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <select value={activeId} onChange={(e) => setActiveId(e.target.value)}>
                {BUILTIN_PROFILES.map((id) => (
                  <option key={id} value={id}>
                    {profileName(id)}
                  </option>
                ))}
                {custom.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </label>
          <button type="button" onClick={duplicate}>
            {t('shortcuts.profile.duplicate')}
          </button>
          {!isBuiltinProfile(activeId) && (
            <>
              <button type="button" onClick={() => setRenaming(profileName(activeId))}>
                {t('shortcuts.profile.rename')}
              </button>
              <button type="button" onClick={deleteProfile}>
                {t('shortcuts.profile.delete')}
              </button>
            </>
          )}
          <button type="button" onClick={() => fileRef.current?.click()}>
            {t('shortcuts.import')}
          </button>
          <button type="button" onClick={onExport}>
            {t('shortcuts.export')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void onImport(file);
            }}
          />
          <input
            className="ms-shortcuts__search"
            type="search"
            value={query}
            placeholder={t('shortcuts.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {notice && <p className="ms-shortcuts__notice">{notice}</p>}
        <div className="ms-shortcuts__body">
          <nav className="ms-shortcuts__contexts">
            {CONTEXTS.map((ctx) => (
              <button
                key={ctx}
                type="button"
                className={!q && ctx === context ? 'ms-shortcuts__ctx--on' : undefined}
                onClick={() => {
                  setQuery('');
                  setContext(ctx);
                  setSelected(null);
                }}
              >
                {t(`shortcuts.context.${ctx}` as Parameters<T>[0])}
              </button>
            ))}
            <p className="ms-shortcuts__hint">{t('shortcuts.contextsHint')}</p>
          </nav>
          <div className="ms-shortcuts__table">
            <table>
              <thead>
                <tr>
                  <th>{t('shortcuts.column.action')}</th>
                  <th>{t('shortcuts.column.keys')}</th>
                  <th>{t('shortcuts.column.origin')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={3} className="ms-shortcuts__none">
                      {t('shortcuts.emptyContext')}
                    </td>
                  </tr>
                )}
                {rows.map((action) => {
                  const combos = bindings[action.id] ?? [];
                  const kinds = combos.map((c) => comboOrigin(action, c));
                  const origins = [
                    ...(kinds.some((o) => o === 'both' || o === 'moetomo') ? ['moetomo'] : []),
                    ...(kinds.some((o) => o === 'both' || o === 'aegisub') ? ['aegisub'] : []),
                    ...(kinds.includes('personal') ? ['personal'] : []),
                  ];
                  const missingAegisub = action.aegisub.filter((c) => !combos.includes(c));
                  return (
                    <tr
                      key={action.id}
                      className={
                        selected?.actionId === action.id ? 'ms-shortcuts__row--on' : undefined
                      }
                      onClick={() => setSelected({ actionId: action.id, combo: null })}
                      onDoubleClick={() =>
                        setCapture({ actionId: action.id, replacing: null, combo: null })
                      }
                    >
                      <td>{actionLabel(t, action)}</td>
                      <td>
                        {combos.length === 0 ? (
                          <span className="ms-shortcuts__none">{t('shortcuts.none')}</span>
                        ) : (
                          combos.map((c) => (
                            <kbd
                              key={c}
                              className={
                                selected?.actionId === action.id && selected.combo === c
                                  ? 'ms-shortcuts__kbd--on'
                                  : undefined
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected({ actionId: action.id, combo: c });
                              }}
                            >
                              {show(c)}
                            </kbd>
                          ))
                        )}
                      </td>
                      <td
                        className={
                          origins.includes('personal') ? 'ms-shortcuts__origin--personal' : ''
                        }
                        title={
                          missingAegisub.length > 0 && activeId === 'substation'
                            ? t('shortcuts.aegisubOverridden', {
                                keys: missingAegisub.map(show).join(', '),
                              })
                            : undefined
                        }
                      >
                        {origins
                          .map((o) => t(`shortcuts.origin.${o}` as Parameters<T>[0]))
                          .join(' · ') || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="ms-shortcuts__foot">
          <button
            type="button"
            disabled={!selected}
            onClick={() =>
              selected && setCapture({ actionId: selected.actionId, replacing: null, combo: null })
            }
          >
            {t('shortcuts.add')}
          </button>
          <button
            type="button"
            disabled={!selected?.combo}
            onClick={() =>
              selected?.combo &&
              setCapture({ actionId: selected.actionId, replacing: selected.combo, combo: null })
            }
          >
            {t('shortcuts.edit')}
          </button>
          <button type="button" disabled={!selected?.combo} onClick={removeSelected}>
            {t('shortcuts.remove')}
          </button>
          <span style={{ flex: 1 }} />
          {!isBuiltinProfile(activeId) && (
            <button type="button" onClick={resetDefaults}>
              {t('shortcuts.reset')}
            </button>
          )}
          <button type="button" className="ms-shortcuts__ok" onClick={() => setOpen(false)}>
            {t('shortcuts.ok')}
          </button>
        </div>
        {capture && captureAction && (
          <div className="ms-shortcuts__capture" role="dialog">
            <h4>{t('shortcuts.capture.title', { action: actionLabel(t, captureAction) })}</h4>
            <p>
              {t('shortcuts.capture.hint', {
                context: t(`shortcuts.context.${captureAction.context}` as Parameters<T>[0]),
              })}
            </p>
            <div className="ms-shortcuts__combo">{capture.combo ? show(capture.combo) : '…'}</div>
            {capture.combo &&
              (captureAlready ? (
                <p className="ms-shortcuts__warn">{t('shortcuts.capture.already')}</p>
              ) : captureConflict ? (
                <p className="ms-shortcuts__warn">
                  {t('shortcuts.capture.conflict', { action: actionLabel(t, captureConflict) })}
                </p>
              ) : (
                <p className="ms-shortcuts__free">{t('shortcuts.capture.free')}</p>
              ))}
            <div className="ms-shortcuts__capture-actions">
              <button type="button" onClick={() => setCapture(null)}>
                {t('shortcuts.capture.cancel')}
              </button>
              {captureConflict && !captureAlready ? (
                <button
                  type="button"
                  className="ms-shortcuts__ok"
                  onClick={() => confirmCapture(true)}
                >
                  {t('shortcuts.capture.replace')}
                </button>
              ) : (
                <button
                  type="button"
                  className="ms-shortcuts__ok"
                  disabled={!capture.combo || captureAlready}
                  onClick={() => confirmCapture(false)}
                >
                  {capture.replacing ? t('shortcuts.capture.save') : t('shortcuts.capture.add')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
