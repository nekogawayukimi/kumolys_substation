import { useEffect, useState } from 'react';
import { formatAssTime } from '@kumolys/subtitle-core';
import type * as Y from 'yjs';
import {
  registerProjectSaveAsker,
  type ProjectSaveAnswer,
  type ProjectSaveDetails,
} from '../../../projectSection';
import { useT } from '../../lib/i18n';

interface Pending {
  details: ProjectSaveDetails;
  resolve: (answer: ProjectSaveAnswer) => void;
}

/**
 * « Enregistrer l'emplacement de la vidéo et la ligne courante ? » : posée à l'enregistrement
 * d'un .ass (Ctrl+S, Fichier › Enregistrer) tant que le réglage vaut « Demander à chaque fois ».
 */
export function ProjectSaveDialog({ doc }: { doc: Y.Doc }) {
  const t = useT();
  const [pending, setPending] = useState<Pending | null>(null);
  const [remember, setRemember] = useState(false);

  useEffect(
    () =>
      registerProjectSaveAsker(
        doc,
        (details) =>
          new Promise<ProjectSaveAnswer>((resolve) => {
            setRemember(false);
            setPending((prev) => {
              prev?.resolve(null);
              return { details, resolve };
            });
          }),
      ),
    [doc],
  );

  if (!pending) return null;
  const { details } = pending;
  const answer = (a: ProjectSaveAnswer) => {
    pending.resolve(a);
    setPending(null);
  };
  return (
    <div className="ms-modal-backdrop" onClick={() => answer(null)}>
      <div
        className="ms-panel ms-project-save"
        role="dialog"
        aria-modal="true"
        aria-label={t('projectSave.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') answer(null);
        }}
      >
        <h3>{t('projectSave.title')}</h3>
        <p className="ms-project-save__hint">{t('projectSave.hint')}</p>
        <dl className="ms-project-save__details">
          <dt>{t('projectSave.video')}</dt>
          <dd>
            {details.videoFile ? (
              <code>{details.videoFile}</code>
            ) : (
              <span>{t('projectSave.noVideo')}</span>
            )}
          </dd>
          <dt>{t('projectSave.line')}</dt>
          <dd>{details.lineNumber ?? '—'}</dd>
          {details.videoFrame !== null && details.videoMs !== null && (
            <>
              <dt>{t('projectSave.position')}</dt>
              <dd>
                {t('projectSave.positionValue', {
                  frame: details.videoFrame,
                  time: formatAssTime(details.videoMs),
                })}
              </dd>
            </>
          )}
        </dl>
        <label className="ms-project-save__remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          {t('projectSave.dontAsk')}
          <small>{t('projectSave.dontAskHint')}</small>
        </label>
        <div className="ms-project-save__actions">
          <button type="button" onClick={() => answer(null)}>
            {t('projectSave.cancel')}
          </button>
          <button type="button" onClick={() => answer({ include: false, remember })}>
            {t('projectSave.without')}
          </button>
          <button
            type="button"
            className="ms-project-save__ok"
            autoFocus
            onClick={() => answer({ include: true, remember })}
          >
            {t('projectSave.with')}
          </button>
        </div>
      </div>
    </div>
  );
}
