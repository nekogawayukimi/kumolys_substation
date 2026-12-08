import type { ReadableMedia } from '../../../readableMedia';
import { useT } from '../../lib/i18n';

/**
 * Carte affichée à la place de la vidéo quand le navigateur ne lit pas l'original : copie
 * lisible en préparation sur le serveur, ou explication quand ce n'est pas possible.
 */
export function ReadableMediaNotice({
  state,
  name,
  onCancel,
  onRetry,
}: {
  state: Exclude<ReadableMedia, { kind: 'direct' } | { kind: 'copy' }>;
  /** Nom du fichier (null : fichier de l'appareil sans nom connu). */
  name: string | null;
  /** Copie préparée par l'app pour ordinateur : arrêter, relancer. */
  onCancel?: () => void;
  onRetry?: () => void;
}) {
  const t = useT();
  if (state.kind === 'checking')
    return <span role="status">{t('videoPreview.readable.checking')}</span>;

  const quoted = name
    ? t('videoPreview.readable.quoted', { name })
    : t('videoPreview.readable.thisVideo');
  const { videoCodec: video, audioCodec: audio } = state;
  const reason =
    video && audio
      ? t('videoPreview.readable.reasonBoth', { video, audio, name: quoted })
      : video
        ? t('videoPreview.readable.reasonVideo', { video, name: quoted })
        : audio
          ? t('videoPreview.readable.reasonAudio', { audio, name: quoted })
          : t('videoPreview.readable.reasonUnknown', { name: quoted });

  if (state.kind === 'preparing') {
    const percent = Math.floor(state.progress * 100);
    const progressText =
      state.remaining === null
        ? t('videoPreview.readable.progress', { percent })
        : state.remaining < 90
          ? t('videoPreview.readable.remainingSeconds', {
              percent,
              seconds: Math.max(1, Math.round(state.remaining)),
            })
          : t('videoPreview.readable.remaining', {
              percent,
              minutes: Math.max(1, Math.round(state.remaining / 60)),
            });
    if (state.local)
      return (
        <div className="ms-readable" role="status" aria-live="polite">
          <div className="ms-readable__title">{t('videoPreview.readable.localPreparingTitle')}</div>
          <p>
            {reason} {t('videoPreview.readable.localPreparingBody')}
          </p>
          <div
            className="ms-readable__bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div style={{ width: `${percent}%` }} />
          </div>
          <div className="ms-readable__progress ms-readable__row">
            <span>{progressText}</span>
            {state.encoder && (
              <span>{t('videoPreview.readable.encoder', { name: state.encoder })}</span>
            )}
          </div>
          <p className="ms-readable__hint">{t('videoPreview.readable.localPreparingHint')}</p>
          {onCancel && (
            <div className="ms-readable__actions">
              <button type="button" onClick={onCancel}>
                {t('videoPreview.readable.cancel')}
              </button>
            </div>
          )}
        </div>
      );
    return (
      <div className="ms-readable" role="status" aria-live="polite">
        <div className="ms-readable__title">{t('videoPreview.readable.preparingTitle')}</div>
        <div
          className="ms-readable__bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div style={{ width: `${percent}%` }} />
        </div>
        <div className="ms-readable__progress">{progressText}</div>
        <p>
          {reason} {t('videoPreview.readable.preparingBody')}
        </p>
        <p className="ms-readable__hint">{t('videoPreview.readable.preparingHint')}</p>
      </div>
    );
  }

  if (state.reason === 'cancelled' || state.reason === 'localFailed')
    return (
      <div className="ms-readable" role="alert">
        <div className="ms-readable__title">{t('videoPreview.readable.localErrorTitle')}</div>
        <p>
          {state.reason === 'cancelled'
            ? t('videoPreview.readable.cancelled')
            : t('videoPreview.readable.localFailed', {
                error: state.detail ?? t('videoPreview.readable.thisVideo'),
              })}
        </p>
        {onRetry && (
          <div className="ms-readable__actions">
            <button type="button" onClick={onRetry}>
              {t('videoPreview.readable.retry')}
            </button>
          </div>
        )}
      </div>
    );

  const [body, hint] =
    state.reason === 'local'
      ? [t('videoPreview.readable.local'), t('videoPreview.readable.localHint')]
      : state.reason === 'noFfmpeg'
        ? [
            `${reason} ${t('videoPreview.readable.noFfmpeg')}`,
            t('videoPreview.readable.noFfmpegHint'),
          ]
        : state.reason === 'busy'
          ? [reason, t('videoPreview.readable.busy')]
          : [reason, t('videoPreview.readable.failed')];
  return (
    <div className="ms-readable" role="alert">
      <div className="ms-readable__title">{t('videoPreview.readable.errorTitle')}</div>
      <p>{body}</p>
      <p className="ms-readable__hint">{hint}</p>
    </div>
  );
}
