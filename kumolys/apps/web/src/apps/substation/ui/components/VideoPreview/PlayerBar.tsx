import { useMediaState } from '@vidstack/react';
import type { MediaPlayerInstance } from '@vidstack/react';
import type { MutableRefObject } from 'react';
import type { FrameRate } from '@kumolys/subtitle-core';
import { formatAssTime, msToFrame } from '@kumolys/subtitle-core';
import { useT } from '../../lib/i18n';
import { PlaybackButtons } from '../PlaybackButtons/PlaybackButtons';
import type { PlaybackButtonsProps } from '../PlaybackButtons/PlaybackButtons';

// Barre du lecteur (Kumolys 1.1, maquettes validées le 07/12/2026) : boutons [▶] ▶ ❚❚ à gauche de
// la barre de progression, temps H:MM:SS.cc suivi du numéro d'image (sans espace, sélectionnable
// et copiable), images par seconde et volume. Toujours pas de plein écran, d'image dans l'image
// ni de bouton lecture sur la vidéo elle-même (§5.3) : un clic sur la vidéo reste sans effet.

interface Props {
  /** Le lecteur (ref, jamais l'instance elle-même : React en mode développement tente d'en
   *  afficher les propriétés et plante sur le proxy de Vidstack). La barre est remontée (key)
   *  à chaque nouveau lecteur. */
  playerRef: MutableRefObject<MediaPlayerInstance | null>;
  currentTimeMs: number;
  frameRate: FrameRate;
  transport: PlaybackButtonsProps;
}

function formatFps(rate: FrameRate, lang: string): string {
  const fps = rate.numerator / rate.denominator;
  return fps.toLocaleString(lang, { maximumFractionDigits: 3 });
}

export function PlayerBar({ playerRef, currentTimeMs, frameRate, transport }: Props) {
  const t = useT();
  const rawDuration = useMediaState('duration', playerRef);
  const duration = Number.isFinite(rawDuration) ? rawDuration : 0;
  const volume = useMediaState('volume', playerRef);
  const timeMs = Math.max(0, currentTimeMs);
  const frame = msToFrame(timeMs, frameRate);
  const lang = typeof document !== 'undefined' ? document.documentElement.lang || 'fr' : 'fr';
  return (
    <div className="ms-player-bar">
      <PlaybackButtons {...transport} />
      <span className="ms-player-bar__time">{formatAssTime(timeMs)}</span>
      <span className="ms-player-bar__frame" title={t('videoPreview.frameNumber')}>
        {String(frame)}
      </span>
      <input
        className="ms-player-bar__seek"
        type="range"
        min={0}
        max={duration || 0}
        step={0.001}
        value={Math.min(timeMs / 1000, duration || 0)}
        disabled={!duration}
        aria-label={t('videoPreview.seek')}
        title={t('videoPreview.seek')}
        onChange={(e) => {
          const player = playerRef.current;
          if (player) player.currentTime = Number(e.target.value);
        }}
      />
      <span className="ms-player-bar__fps">
        {t('videoPreview.fps', { fps: formatFps(frameRate, lang) })}
      </span>
      <input
        className="ms-player-bar__volume"
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        aria-label={t('videoPreview.volume')}
        title={t('videoPreview.volume')}
        onChange={(e) => {
          const player = playerRef.current;
          if (player) player.volume = Number(e.target.value);
        }}
      />
    </div>
  );
}
