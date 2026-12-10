import { apiFetch } from '../../lib/http';
import { useEffect, useRef, useState } from 'react';
import type { AiSettings, SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import type { LineHistoryChange } from '../../hooks/useRealtimeProject';
import { useT } from '../../lib/i18n';
import { substationHost, type HostAiSettings } from '../../../hostServices';
import { AI_PROVIDER_LABELS } from '../../lib/aiProviders';

interface Props {
  open: boolean;
  project: SubtitleProject | null;
  selectedLineIds: string[];
  /** Kumolys : la traduction arrive ligne par ligne et s'écrit dans le document partagé. */
  updateLine: (
    lineId: string,
    changes: Partial<SubtitleLine>,
    historyChange?: LineHistoryChange,
  ) => void;
  /** Empile un instantané des lignes courantes sur la pile d'annulation (Ctrl+Z) AVANT de
   * lancer le lot — voir `pushUndoSnapshot` dans useRealtimeProject.ts : un seul Ctrl+Z annule
   * alors toute la traduction d'un coup, plutôt qu'une ligne à la fois. */
  onPushUndoSnapshot: () => void;
  onClose: () => void;
}

interface DoneEvent {
  done: number;
  total: number;
  cancelled: boolean;
}

const MANY_LINES_CONFIRM_THRESHOLD = 50;

const textareaStyle: React.CSSProperties = {
  width: '100%',
  padding: 8,
  marginBottom: 10,
  background: 'var(--ms-bg-panel-raised)',
  border: '1px solid var(--ms-border)',
  color: 'var(--ms-text)',
  borderRadius: 4,
  minHeight: 60,
  resize: 'vertical',
  fontFamily: 'inherit',
};

const inputStyle: React.CSSProperties = { ...textareaStyle, minHeight: 'auto', resize: 'none' };

/**
 * Menu Boîte à outils → « Traduction IA » (§5.16, Ajouté 14/09/2026, sur demande, inspiré d'un
 * script Python de référence fourni par l'utilisateur) : traduit les lignes sélectionnées OU
 * tout le projet au choix, vers une langue cible, avec un contexte optionnel (synopsis) — voir
 * `docs/CAHIER_DES_CHARGES.md` §5.16 pour le détail de l'architecture (job Socket.io côté
 * serveur, une ligne à la fois, plutôt qu'une route REST bloquante).
 *
 * Contrairement aux autres modales de la Boîte à outils (FrenchCorrectionsModal,
 * SpellcheckModal...), qui transforment le texte directement côté client, la traduction
 * APPELLE DES API EXTERNES PAYANTES potentiellement lentes : elle est pilotée par le SERVEUR
 * (`ai-translate:run`, apps/server/src/socket.ts), une ligne à la fois, avec progression
 * renvoyée au fil de l'eau — chaque ligne traduite est appliquée et diffusée à tous les
 * collaborateurs exactement comme une modification normale (`line:updated`), donc visible en
 * temps réel chez eux aussi, avec une entrée d'historique par ligne. Annulable en cours de
 * route (`ai-translate:cancel`) : les lignes déjà traduites au moment de l'annulation restent
 * traduites (pas de retour en arrière partiel — Ctrl+Z après coup annule tout le lot déjà
 * appliqué en un coup, voir `onPushUndoSnapshot`).
 */
export function AiTranslateModal({
  open,
  project,
  selectedLineIds,
  updateLine,
  onPushUndoSnapshot,
  onClose,
}: Props) {
  const t = useT();
  const [scope, setScope] = useState<'selection' | 'all'>('selection');
  const [targetLanguage, setTargetLanguage] = useState('');
  const [context, setContext] = useState('');
  const [settings, setSettings] = useState<AiSettings | null>(null);
  // App pour ordinateur : réglages et traduction par l'app (clé du trousseau ou du compte).
  const hostAi = substationHost().ai;
  const [hostSettings, setHostSettings] = useState<HostAiSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [finished, setFinished] = useState<DoneEvent | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const runningRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  // Le projet le plus récent (les co-éditeurs continuent d'écrire pendant la traduction).
  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    if (!open) return;
    setScope(selectedLineIds.length > 0 ? 'selection' : 'all');
    setTargetLanguage('');
    setContext('');
    setRunning(false);
    runningRef.current = false;
    setProgress(null);
    setErrors([]);
    setFinished(null);
    setStartError(null);
    setSettingsLoading(true);
    if (hostAi) {
      const refresh = () =>
        hostAi
          .settings()
          .then((h) => {
            setHostSettings(h);
            setSettings({
              provider: h.provider,
              model: h.model,
              apiKeySet: h.apiKeySet,
            } as AiSettings);
          })
          .catch(() => setSettings(null))
          .finally(() => setSettingsLoading(false));
      void refresh();
      // Réglages changés dans les préférences de l'app pendant que la fenêtre est ouverte.
      window.addEventListener('focus', refresh);
      return () => window.removeEventListener('focus', refresh);
    }
    apiFetch('/api/me/ai-settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AiSettings | null) => setSettings(data))
      .catch(() => setSettings(null))
      .finally(() => setSettingsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!open) return null;

  const isConfigured = Boolean(settings?.apiKeySet && settings?.provider && settings?.model);
  const commentIds = new Set((project?.lines ?? []).filter((l) => l.isComment).map((l) => l.id));
  const selectionCount = selectedLineIds.filter((id) => !commentIds.has(id)).length;
  const allCount = (project?.lines ?? []).filter((l) => !l.isComment).length;
  const targetCount = scope === 'selection' ? selectionCount : allCount;

  function handleStart() {
    if (!project || !targetLanguage.trim() || targetCount === 0) return;
    if (
      targetCount > MANY_LINES_CONFIRM_THRESHOLD &&
      !window.confirm(t('aiTranslate.confirmMany', { count: targetCount }))
    ) {
      return;
    }
    const lineIds =
      scope === 'selection'
        ? selectedLineIds.filter((id) => !commentIds.has(id))
        : project.lines.filter((l) => !l.isComment).map((l) => l.id);
    onPushUndoSnapshot();
    setRunning(true);
    runningRef.current = true;
    setProgress({ done: 0, total: lineIds.length });
    setErrors([]);
    setFinished(null);
    setStartError(null);
    void run(lineIds, targetLanguage.trim(), context.trim() || null);
  }

  /** Une ligne à la fois, avec les cinq répliques précédentes comme contexte (comme Moetomo). */
  async function run(lineIds: string[], language: string, synopsis: string | null) {
    const controller = new AbortController();
    abortRef.current = controller;
    const previous: string[] = [];
    let done = 0;
    for (const id of lineIds) {
      if (controller.signal.aborted) break;
      const line = projectRef.current?.lines.find((l) => l.id === id);
      done += 1;
      const plain = line?.text.replace(/\{[^}]*\}/g, '').trim();
      if (!line || !plain) {
        setProgress({ done, total: lineIds.length });
        continue;
      }
      if (hostAi) {
        try {
          const text = await hostAi.translate(
            {
              text: line.text,
              targetLanguage: language,
              context: synopsis,
              previousContext: previous.length > 0 ? previous.join('\n') : null,
            },
            controller.signal,
          );
          const current = projectRef.current?.lines.find((l) => l.id === id);
          if (current) {
            updateLine(
              id,
              { text },
              {
                field: 'text',
                before: current.text,
                after: text,
                note: t('aiTranslate.historyNote', { language }),
              },
            );
          }
          previous.push(text.replace(/\{[^}]*\}/g, '').trim());
          if (previous.length > 5) previous.shift();
        } catch (err) {
          if (controller.signal.aborted) break;
          const message = err instanceof Error ? err.message : String(err);
          if ((err as { code?: string }).code === 'not_configured') {
            setStartError(message);
            break;
          }
          setErrors((prev) => (prev.length >= 8 ? prev : [...prev, message]));
        }
        setProgress({ done, total: lineIds.length });
        continue;
      }
      try {
        const res = await apiFetch('/api/ai/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: line.text,
            targetLanguage: language,
            context: synopsis,
            previousContext: previous.length > 0 ? previous.join('\n') : null,
          }),
        });
        const body = (await res.json().catch(() => null)) as {
          text?: string;
          error?: { code?: string; message?: string };
        } | null;
        if (!res.ok || typeof body?.text !== 'string') {
          const message = body?.error?.message ?? `HTTP ${res.status}`;
          // Pas de fournisseur paramétré : inutile d'insister sur les lignes suivantes.
          if (res.status === 409) {
            setStartError(message);
            break;
          }
          setErrors((prev) => (prev.length >= 8 ? prev : [...prev, message]));
        } else {
          const current = projectRef.current?.lines.find((l) => l.id === id);
          if (current) {
            updateLine(
              id,
              { text: body.text },
              {
                field: 'text',
                before: current.text,
                after: body.text,
                note: t('aiTranslate.historyNote', { language }),
              },
            );
          }
          previous.push(body.text.replace(/\{[^}]*\}/g, '').trim());
          if (previous.length > 5) previous.shift();
        }
      } catch (err) {
        if (controller.signal.aborted) break;
        const message = err instanceof Error ? err.message : String(err);
        setErrors((prev) => (prev.length >= 8 ? prev : [...prev, message]));
      }
      setProgress({ done, total: lineIds.length });
    }
    abortRef.current = null;
    setRunning(false);
    runningRef.current = false;
    setFinished({ done, total: lineIds.length, cancelled: controller.signal.aborted });
  }

  function handleCancel() {
    abortRef.current?.abort();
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
      onClick={running ? undefined : onClose}
    >
      <div
        className="ms-panel"
        style={{ padding: 16, width: 460 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{t('aiTranslate.title')}</h3>

        {hostAi && hostSettings && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              fontSize: 12,
              padding: '6px 10px',
              margin: '0 0 10px',
              background: 'var(--ms-bg-panel-raised)',
              border: '1px solid var(--ms-border)',
              borderRadius: 6,
            }}
          >
            <span>
              {hostSettings.provider && hostSettings.model
                ? `${AI_PROVIDER_LABELS[hostSettings.provider as keyof typeof AI_PROVIDER_LABELS] ?? hostSettings.provider} · ${hostSettings.model} · `
                : ''}
              {hostSettings.source === 'local'
                ? t('aiTranslate.keyLocal')
                : t('aiTranslate.keyInstance')}
            </span>
            <button type="button" onClick={() => hostAi.openSettings()} disabled={running}>
              {t('aiTranslate.settings')}
            </button>
          </div>
        )}

        {!settingsLoading && !isConfigured && (
          <p style={{ fontSize: 12, color: 'var(--ms-danger, #e05252)' }}>
            {t('aiTranslate.notConfigured')}
          </p>
        )}
        {/* « Paramètres IA » a quitté la Boîte à outils (10/12/2026) : on y accède d'ici. */}
        {!hostAi && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 10px' }}>
            <button
              type="button"
              disabled={running}
              onClick={() => document.dispatchEvent(new CustomEvent('ms:open-ai-settings'))}
            >
              {t('aiTranslate.settings')}
            </button>
          </div>
        )}

        <fieldset disabled={running} style={{ border: 'none', padding: 0, margin: 0 }}>
          <div style={{ display: 'flex', gap: 16, fontSize: 12, marginBottom: 10 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="radio"
                checked={scope === 'selection'}
                onChange={() => setScope('selection')}
                disabled={selectionCount === 0}
              />
              {t('aiTranslate.scope.selection', { count: selectionCount })}
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} />
              {t('aiTranslate.scope.all', { count: allCount })}
            </label>
          </div>

          <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
            {t('aiTranslate.targetLanguageLabel')}
          </label>
          <input
            value={targetLanguage}
            onChange={(e) => setTargetLanguage(e.target.value)}
            placeholder={t('aiTranslate.targetLanguagePlaceholder')}
            style={inputStyle}
          />

          <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
            {t('aiTranslate.contextLabel')}
          </label>
          <textarea
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder={t('aiTranslate.contextPlaceholder')}
            style={textareaStyle}
          />
        </fieldset>

        {running && progress && (
          <div style={{ margin: '8px 0' }}>
            <div
              style={{
                height: 6,
                background: 'var(--ms-bg-panel-raised)',
                borderRadius: 3,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                  background: 'var(--ms-accent, #4a90d9)',
                  transition: 'width 150ms linear',
                }}
              />
            </div>
            <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', margin: '4px 0 0' }}>
              {t('aiTranslate.progress', { done: progress.done, total: progress.total })}
            </p>
          </div>
        )}

        {finished && (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', margin: '8px 0' }}>
            {t('aiTranslate.finished', {
              cancelled: finished.cancelled ? t('aiTranslate.finished.cancelledSuffix') : '',
              done: finished.done,
              total: finished.total,
              errors:
                errors.length > 0
                  ? t('aiTranslate.finished.errorsSuffix', { count: errors.length })
                  : '',
            })}
          </p>
        )}

        {startError && (
          <p style={{ fontSize: 12, color: 'var(--ms-danger, #e05252)', margin: '8px 0' }}>
            {startError}
          </p>
        )}

        {errors.length > 0 && (
          <ul
            style={{
              fontSize: 11,
              color: 'var(--ms-danger, #e05252)',
              margin: '0 0 8px',
              paddingLeft: 18,
            }}
          >
            {errors.map((message, i) => (
              <li key={i}>{message}</li>
            ))}
          </ul>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
          {running ? (
            <button type="button" onClick={handleCancel}>
              {t('common.cancel')}
            </button>
          ) : (
            <>
              <button type="button" onClick={onClose}>
                {t('common.close')}
              </button>
              <button
                type="button"
                onClick={handleStart}
                disabled={!isConfigured || !targetLanguage.trim() || targetCount === 0}
              >
                {t('aiTranslate.start')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
