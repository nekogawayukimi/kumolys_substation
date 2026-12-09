import { useEffect } from 'react';
import { formatAssTime } from '@kumolys/subtitle-core';
import type { ProjectNotice } from '../../hooks/useProjectRestore';
import { useT } from '../../lib/i18n';

/** « Projet repris » (disparaît seul) ou « Vidéo introuvable » (reste jusqu'à fermeture). */
export function ProjectNoticeToast({
  notice,
  onClose,
}: {
  notice: ProjectNotice | null;
  onClose: () => void;
}) {
  const t = useT();
  useEffect(() => {
    if (notice?.kind !== 'restored') return;
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
  }, [notice, onClose]);
  if (!notice) return null;
  const missing = notice.kind === 'missing';
  return (
    <div
      className={`ms-project-notice${missing ? ' ms-project-notice--warn' : ''}`}
      role={missing ? 'alert' : 'status'}
    >
      <button
        type="button"
        className="ms-project-notice__close"
        aria-label={t('projectNotice.close')}
        onClick={onClose}
      >
        ✕
      </button>
      <b>{missing ? `⚠ ${t('projectNotice.missingTitle')}` : `✓ ${t('projectNotice.restored')}`}</b>
      {missing && notice.videoFile && (
        <div>{t('projectNotice.missingText', { path: notice.videoFile })}</div>
      )}
      {!missing && notice.videoFile && (
        <div>{t('projectNotice.video', { path: notice.videoFile })}</div>
      )}
      {notice.lineNumber !== null && (
        <div>
          {missing
            ? t('projectNotice.lineKept', { line: notice.lineNumber })
            : notice.videoFrame !== null && notice.videoMs !== null
              ? `${t('projectNotice.line', { line: notice.lineNumber })} · ${t(
                  'projectNotice.position',
                  { frame: notice.videoFrame, time: formatAssTime(notice.videoMs) },
                )}`
              : t('projectNotice.line', { line: notice.lineNumber })}
        </div>
      )}
    </div>
  );
}
