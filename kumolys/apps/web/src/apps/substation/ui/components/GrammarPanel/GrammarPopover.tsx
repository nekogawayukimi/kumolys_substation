import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { issueKey, type GrammarIssue } from '../../lib/grammar';
import { clampMenuPosition } from '../../lib/menuPosition';
import { useT } from '../../lib/i18n';
import { useGrammarStore } from '../../state/grammarStore';
import { useUiStore } from '../../state/uiStore';
import { useGrammarActions } from './context';

export interface GrammarPopoverProps {
  issue: GrammarIssue;
  lineId: string;
  x: number;
  y: number;
  /** Bulle (clic) ou menu (clic droit). */
  mode: 'bubble' | 'menu';
  onReplace: (replacement: string) => void;
  onClose: () => void;
  /** Entrées de fin du menu (Couper, Copier, Coller). */
  extra?: { label: string; shortcut?: string; onSelect: () => void; disabled?: boolean }[];
}

/** Bulle d'explication et menu d'une détection (maquettes 1 et 3). */
export function GrammarPopover({
  issue,
  lineId,
  x,
  y,
  mode,
  onReplace,
  onClose,
  extra,
}: GrammarPopoverProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const actions = useGrammarActions();

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Enter' && issue.replacements[0] !== undefined) {
        e.preventDefault();
        e.stopPropagation();
        onReplace(issue.replacements[0]);
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onClose);
    };
  }, [issue, onClose, onReplace]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pos = clampMenuPosition({ left: x, top: y }, { width: rect.width, height: rect.height });
    el.style.left = `${pos.left}px`;
    el.style.top = `${pos.top}px`;
  }, [x, y]);

  const replace = (value: string) => {
    onReplace(value);
    onClose();
  };
  const ignoreHere = () => {
    useGrammarStore.getState().ignoreHere(issueKey(lineId, issue));
    onClose();
  };
  const ignoreWord = () => {
    useGrammarStore.getState().ignoreWord(issue.text);
    onClose();
  };
  const ignoreRule = () => {
    const s = useUiStore.getState();
    s.setGrammarSettings({ ignoredRules: [...s.grammarSettings.ignoredRules, issue.ruleId] });
    onClose();
  };
  const addMine = () => {
    const s = useUiStore.getState();
    s.setGrammarSettings({ userWords: [...s.grammarSettings.userWords, issue.text] });
    onClose();
  };
  const addProject = () => {
    actions.addProjectWord(issue.text);
    onClose();
  };
  const spelling = issue.kind === 'spelling';
  const message = issue.message || t('grammar.unknownWord');
  const kindLabel = t(`grammar.kind.${issue.kind}`);

  if (mode === 'bubble') {
    return createPortal(
      <div ref={ref} className="ms-gr-pop" role="dialog" style={{ left: x, top: y }}>
        <div className="ms-gr-pop__title">
          <i className={`ms-gr-dot ms-gr-dot--${issue.kind}`}>&nbsp;</i>
          {kindLabel}
          {issue.ruleDescription ? ` · ${issue.ruleDescription}` : ''}
        </div>
        <p className="ms-gr-pop__msg">{message}</p>
        {issue.replacements.length > 0 && (
          <div className="ms-gr-sugg">
            {issue.replacements.slice(0, 5).map((r) => (
              <button key={r} type="button" disabled={!actions.canWrite} onClick={() => replace(r)}>
                {r || t('grammar.deleteSuggestion')}
              </button>
            ))}
          </div>
        )}
        <div className="ms-gr-links">
          <button type="button" onClick={ignoreHere}>
            {t('grammar.ignoreHere')}
          </button>
          {spelling ? (
            <button type="button" onClick={addMine}>
              {t('grammar.addToMine')}
            </button>
          ) : (
            <button type="button" onClick={ignoreRule}>
              {t('grammar.ignoreRule')}
            </button>
          )}
          {issue.url && (
            <a href={issue.url} target="_blank" rel="noreferrer noopener">
              {t('grammar.learnMore')}
            </a>
          )}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={ref}
      className="ms-context-menu"
      role="menu"
      style={{ left: x, top: y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="ms-gr-menu-head">
        {kindLabel} · {issue.message ? issue.message.slice(0, 70) : t('grammar.unknownWord')}
      </div>
      {issue.replacements.slice(0, 5).map((r, i) => (
        <button
          key={r}
          type="button"
          role="menuitem"
          className="ms-menu-dropdown__item ms-gr-menu-sugg"
          disabled={!actions.canWrite}
          onClick={() => replace(r)}
        >
          <span>{r || t('grammar.deleteSuggestion')}</span>
          {i === 0 && (
            <span style={{ opacity: 0.7, fontWeight: 400 }}>{t('grammar.enterKey')}</span>
          )}
        </button>
      ))}
      {issue.replacements.length === 0 && (
        <div className="ms-gr-menu-head">{t('grammar.noSuggestion')}</div>
      )}
      <hr className="ms-gr-sep" />
      <button type="button" role="menuitem" className="ms-menu-dropdown__item" onClick={ignoreHere}>
        {t('grammar.ignoreHere')}
      </button>
      {spelling ? (
        <>
          <button
            type="button"
            role="menuitem"
            className="ms-menu-dropdown__item"
            onClick={ignoreWord}
          >
            {t('grammar.ignoreInFile')}
          </button>
          <hr className="ms-gr-sep" />
          <button
            type="button"
            role="menuitem"
            className="ms-menu-dropdown__item"
            disabled={!actions.canWrite}
            onClick={addProject}
          >
            {t('grammar.addToProject')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ms-menu-dropdown__item"
            onClick={addMine}
          >
            {t('grammar.addToMine')}
          </button>
        </>
      ) : (
        <button
          type="button"
          role="menuitem"
          className="ms-menu-dropdown__item"
          onClick={ignoreRule}
        >
          {t('grammar.ignoreRule')}
        </button>
      )}
      {extra && extra.length > 0 && (
        <>
          <hr className="ms-gr-sep" />
          {extra.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="ms-menu-dropdown__item"
              disabled={item.disabled}
              onClick={() => {
                item.onSelect();
                onClose();
              }}
            >
              <span>{item.label}</span>
              {item.shortcut && <span style={{ opacity: 0.7 }}>{item.shortcut}</span>}
            </button>
          ))}
        </>
      )}
    </div>,
    document.body,
  );
}
