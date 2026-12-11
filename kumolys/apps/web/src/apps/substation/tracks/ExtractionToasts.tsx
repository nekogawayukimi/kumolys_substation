import { createPortal } from 'react-dom';
import { useT } from '../../../i18n';
import { canShowDestination, showDestination } from './destination';
import { useExtractionStore } from './extraction';
import './tracks.css';

/** Avancement des extractions et « Ouvrir le dossier » / « Ouvrir dans Substation ». */
export function ExtractionToasts({
  onOpen,
}: {
  onOpen: (file: { space: string; path: string; name: string }) => void;
}) {
  const { t } = useT();
  const jobs = useExtractionStore((s) => s.jobs);
  const dismiss = useExtractionStore((s) => s.dismiss);
  if (!jobs.length) return null;
  return createPortal(
    <div className="sst-toasts">
      {jobs.map((job) => {
        const where =
          job.destination.kind === 'download' ? t('Téléchargements') : job.destination.label;
        if (!job.finished)
          return (
            <div key={job.id} className="sst-toast" role="status">
              <b>
                {t('Extraction des pistes · {done} / {total}', {
                  done: job.done.length,
                  total: job.planned.length,
                })}
              </b>
              {job.done.map((n) => (
                <div key={n}>✓ {n}</div>
              ))}
              {job.current && (
                <div>
                  … {job.current.name}
                  {job.current.progress !== null && (
                    <>
                      {' '}
                      <span className="sst-bar">
                        <i style={{ width: `${job.current.progress * 100}%` }} />
                      </span>{' '}
                      {Math.round(job.current.progress * 100)} %
                    </>
                  )}
                </div>
              )}
              <div className="sst-toast-actions">
                <button type="button" onClick={() => job.abort.abort()}>
                  {t('Arrêter')}
                </button>
              </div>
            </div>
          );
        const failed = job.error !== null;
        return (
          <div
            key={job.id}
            className={`sst-toast${failed ? ' sst-toast--warn' : ''}`}
            role="status"
          >
            <b>
              {failed
                ? job.error === 'aborted'
                  ? t('Extraction arrêtée')
                  : t('Extraction interrompue : {error}', { error: job.error ?? '' })
                : job.done.length === 1
                  ? t('✓ 1 piste extraite')
                  : t('✓ {n} pistes extraites', { n: job.done.length })}
            </b>
            {job.done.length > 0 && where && <div>{t('dans {where}', { where })}</div>}
            <div className="sst-toast-actions">
              {job.done.length > 0 && canShowDestination(job.destination) && (
                <button type="button" onClick={() => showDestination(job.destination)}>
                  {t('Ouvrir le dossier')}
                </button>
              )}
              {job.openable && (
                <button type="button" onClick={() => job.openable && onOpen(job.openable)}>
                  {t('Ouvrir dans Substation')}
                </button>
              )}
              <button type="button" onClick={() => dismiss(job.id)}>
                {t('Fermer')}
              </button>
            </div>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
