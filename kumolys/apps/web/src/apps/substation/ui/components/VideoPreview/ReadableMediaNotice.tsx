import type { ReadableMedia } from '../../../readableMedia';
import { useT } from '../../lib/i18n';

/**
 * Carte affichée à la place de la vidéo quand le navigateur ne lit pas l'original : copie
 * lisible en préparation sur le serveur, ou explication quand ce n'est pas possible.
 */
export function ReadableMediaNotice({
  state,
  name,
}: {
  state: Exclude<ReadableMedia, { kind: 'direct' } | { kind: 'copy' }>;
  /** Nom du fichier de Kumolys (null : fichier de l'appareil). */
  name: string | null;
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
        <div className="ms-readable__progress">
          {state.remaining === null
            ? t('videoPreview.readable.progress', { percent })
            : t('videoPreview.readable.remaining', {
                percent,
                minutes: Math.max(1, Math.round(state.remaining / 60)),
              })}
        </div>
        <p>
          {reason} {t('videoPreview.readable.preparingBody')}
        </p>
        <p className="ms-readable__hint">{t('videoPreview.readable.preparingHint')}</p>
      </div>
    );
  }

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
