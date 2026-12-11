// Fenêtre d'exécution d'un script : progression, tâche en cours, journal, « Arrêter ».
// N'apparaît que si le script dure ou écrit dans le journal ; rien n'est appliqué si on l'arrête.

import { useEffect, useRef } from 'react';
import { useT } from '../../lib/i18n';

export interface ScriptRunView {
  title: string;
  phase: 'loading' | 'running' | 'done' | 'error';
  percent?: number;
  task?: string;
  log: string[];
  message?: string;
}

interface Props {
  view: ScriptRunView;
  onStop: () => void;
  onClose: () => void;
}

export function ScriptRunModal({ view, onStop, onClose }: Props) {
  const t = useT();
  const logRef = useRef<HTMLPreElement>(null);
  const running = view.phase === 'loading' || view.phase === 'running';

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view.log.length]);

  const status =
    view.phase === 'loading'
      ? t('scripts.run.loading')
      : view.phase === 'running'
        ? (view.task ?? t('scripts.run.running'))
        : view.phase === 'error'
          ? t('scripts.run.failed')
          : t('scripts.run.finished');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 55,
      }}
    >
      <div
        className="ms-panel"
        role="dialog"
        aria-label={view.title}
        style={{ padding: 16, width: 480, maxWidth: '92vw' }}
      >
        <h3 style={{ marginTop: 0, fontSize: 14 }}>{view.title}</h3>
        <div style={{ fontSize: 12, marginBottom: 6 }}>{status}</div>
        {running && (
          <div
            style={{
              height: 6,
              borderRadius: 3,
              background: 'var(--ms-border)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.max(2, Math.min(100, view.percent ?? 0))}%`,
                background: 'var(--ms-accent)',
                transition: 'width 120ms linear',
              }}
            />
          </div>
        )}
        {view.message && (
          <p
            style={{ fontSize: 12, color: view.phase === 'error' ? 'var(--ms-error)' : undefined }}
          >
            {view.message}
          </p>
        )}
        {view.log.length > 0 && (
          <>
            <div style={{ fontSize: 12, marginTop: 10, color: 'var(--ms-text-muted)' }}>
              {t('scripts.run.log')}
            </div>
            <pre
              ref={logRef}
              style={{
                fontSize: 11,
                maxHeight: 220,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                margin: '4px 0 0',
                padding: 8,
                background: 'rgba(0,0,0,0.25)',
                borderRadius: 4,
              }}
            >
              {view.log.join('')}
            </pre>
          </>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          {running ? (
            <button type="button" onClick={onStop}>
              {t('scripts.run.stop')}
            </button>
          ) : (
            <button type="button" onClick={onClose}>
              {t('scripts.run.close')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
