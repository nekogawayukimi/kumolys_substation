import { useEffect, useRef, useState } from 'react';
import type { SubtitleProject } from '@kumolys/subtitle-core';
import {
  GRAMMAR_LANGUAGES,
  INFO_LANGUAGE,
  INFO_STYLES,
  INFO_WORDS,
  NO_CHECK,
  USER_WORDS_MAX,
  projectLanguage,
  projectWords,
  serializeStyleLanguages,
  serializeWords,
  styleLanguages,
  type TypographyMode,
} from '../../lib/grammar';
import { useT } from '../../lib/i18n';
import { useUiStore } from '../../state/uiStore';
import './grammar.css';

interface Props {
  project: SubtitleProject | null;
  canWrite: boolean;
  updateScriptInfo: (info: SubtitleProject['scriptInfo']) => void;
}

const words = (text: string) =>
  text
    .split(/\r?\n/)
    .map((w) => w.replace(/\/.*$/, '').trim())
    .filter((w) => w && !/^\d+$/.test(w));

/**
 * Réglages du correcteur (maquette 4) : langue du projet et par style (dans le fichier, communes
 * aux co-éditeurs), ce qui est vérifié, mon dictionnaire (compte), dictionnaire du projet
 * (fichier) et règles ignorées.
 */
export function GrammarSettingsModal({ project, canWrite, updateScriptInfo }: Props) {
  const t = useT();
  const open = useUiStore((s) => s.grammarSettingsOpen);
  const settings = useUiStore((s) => s.grammarSettings);
  const set = useUiStore((s) => s.setGrammarSettings);
  const close = () => useUiStore.getState().setGrammarSettingsOpen(false);
  const [mine, setMine] = useState('');
  const [projectList, setProjectList] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMine(settings.userWords.join('\n'));
    setProjectList(projectWords(project).join('\n'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const writeInfo = (patch: Record<string, string>) => {
    if (!project || !canWrite) return;
    const rawExtra = { ...project.scriptInfo.rawExtra, ...patch };
    for (const [k, v] of Object.entries(patch)) if (!v) delete rawExtra[k];
    updateScriptInfo({ ...project.scriptInfo, rawExtra });
  };
  const byStyle = styleLanguages(project);
  const setStyleLanguage = (name: string, code: string) => {
    const next = { ...byStyle };
    if (code) next[name] = code;
    else delete next[name];
    writeInfo({ [INFO_STYLES]: serializeStyleLanguages(next) });
  };
  const saveWords = () => {
    set({ userWords: words(mine).slice(0, USER_WORDS_MAX) });
    if (project && canWrite) {
      const next = serializeWords(words(projectList));
      if (next !== serializeWords(projectWords(project))) writeInfo({ [INFO_WORDS]: next });
    }
    close();
  };
  const importFile = async (file: File) => {
    const text = await file.text();
    setMine((m) => [...new Set([...words(m), ...words(text)])].join('\n'));
  };
  const exportMine = () => {
    const blob = new Blob([`${words(mine).join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'kumolys-dictionnaire.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const toggle = (key: 'live' | 'grammar' | 'style' | 'oral') => (
    <input
      type="checkbox"
      checked={settings[key]}
      onChange={(e) => set({ [key]: e.target.checked })}
    />
  );
  const languageOptions = GRAMMAR_LANGUAGES.map((code) => (
    <option key={code} value={code}>
      {t(`grammar.lang.${code}`)}
    </option>
  ));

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
      onClick={close}
    >
      <div
        className="ms-panel ms-gr-settings"
        style={{
          padding: 18,
          width: 640,
          maxWidth: 'calc(100vw - 24px)',
          maxHeight: 'calc(100vh - 24px)',
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{t('grammar.settings.title')}</h3>
        <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', marginTop: 0 }}>
          {t('grammar.settings.description')}
        </p>

        <div className="ms-gr-section">{t('grammar.settings.languages')}</div>
        <div className="ms-gr-row">
          <div>
            {t('grammar.settings.projectLanguage')}
            <small>{t('grammar.settings.projectLanguageHint')}</small>
          </div>
          <select
            value={projectLanguage(project)}
            disabled={!project || !canWrite}
            onChange={(e) => writeInfo({ [INFO_LANGUAGE]: e.target.value })}
          >
            {languageOptions}
          </select>
        </div>
        {project && project.styles.length > 0 && (
          <div className="ms-gr-row" style={{ alignItems: 'flex-start' }}>
            <div>
              {t('grammar.settings.styleLanguages')}
              <small>{t('grammar.settings.styleLanguagesHint')}</small>
            </div>
            <div style={{ display: 'grid', gap: 4 }}>
              {project.styles.map((s) => (
                <label key={s.id} style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <span>{s.name}</span>
                  <select
                    value={byStyle[s.name] ?? ''}
                    disabled={!canWrite}
                    onChange={(e) => setStyleLanguage(s.name, e.target.value)}
                  >
                    <option value="">{t('grammar.settings.styleSameAsProject')}</option>
                    <option value={NO_CHECK}>{t('grammar.settings.styleNoCheck')}</option>
                    {languageOptions}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="ms-gr-section">{t('grammar.settings.checked')}</div>
        <label className="ms-gr-row">
          <span>{t('grammar.settings.live')}</span>
          {toggle('live')}
        </label>
        <label className="ms-gr-row">
          <span>{t('grammar.settings.grammar')}</span>
          {toggle('grammar')}
        </label>
        <label className="ms-gr-row">
          <span>{t('grammar.settings.style')}</span>
          {toggle('style')}
        </label>
        <div className="ms-gr-row">
          <div>
            {t('grammar.settings.typography')}
            <small>{t('grammar.settings.typographyHint')}</small>
          </div>
          <select
            value={settings.typography}
            onChange={(e) => set({ typography: e.target.value as TypographyMode })}
          >
            <option value="h">{t('grammar.settings.typography.h')}</option>
            <option value="unicode">{t('grammar.settings.typography.unicode')}</option>
            <option value="off">{t('grammar.settings.typography.off')}</option>
          </select>
        </div>
        <label className="ms-gr-row">
          <div>
            {t('grammar.settings.oral')}
            <small>{t('grammar.settings.oralHint')}</small>
          </div>
          {toggle('oral')}
        </label>

        <div className="ms-gr-section">{t('grammar.settings.dictionaries')}</div>
        <div style={{ margin: '6px 0' }}>
          <div className="ms-gr-row" style={{ borderBottom: 0 }}>
            <div>
              {t('grammar.settings.mine', { count: words(mine).length })}
              <small>{t('grammar.settings.mineHint')}</small>
            </div>
            <span>
              <button type="button" className="ms-gr-btn" onClick={() => fileRef.current?.click()}>
                {t('grammar.settings.import')}
              </button>
              <button type="button" className="ms-gr-btn" onClick={exportMine}>
                {t('grammar.settings.export')}
              </button>
            </span>
          </div>
          <textarea value={mine} onChange={(e) => setMine(e.target.value)} spellCheck={false} />
          <input
            ref={fileRef}
            type="file"
            accept=".dic,.txt,text/plain"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importFile(file);
            }}
          />
        </div>
        <div style={{ margin: '6px 0' }}>
          <div className="ms-gr-row" style={{ borderBottom: 0 }}>
            <div>
              {t('grammar.settings.project', { count: words(projectList).length })}
              <small>{t('grammar.settings.projectHint')}</small>
            </div>
          </div>
          <textarea
            value={projectList}
            disabled={!project || !canWrite}
            onChange={(e) => setProjectList(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div className="ms-gr-row" style={{ alignItems: 'flex-start' }}>
          <div>{t('grammar.settings.ignoredRules', { count: settings.ignoredRules.length })}</div>
          <div className="ms-gr-tags">
            {settings.ignoredRules.map((rule) => (
              <button
                key={rule}
                type="button"
                className="ms-gr-chip"
                title={t('grammar.settings.restoreRule')}
                onClick={() =>
                  set({ ignoredRules: settings.ignoredRules.filter((r) => r !== rule) })
                }
              >
                {rule} ✕
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" className="ms-gr-btn--primary" onClick={saveWords}>
            {t('grammar.settings.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
