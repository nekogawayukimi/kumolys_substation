import type { ReactNode } from 'react';
import { useT } from '../../lib/i18n';

// Icônes de lecture vectorielles (Kumolys 1.1, maquettes validées le 07/12/2026) : même taille,
// même trait et même alignement sous la vidéo et sous la forme d'onde, à la place des caractères
// texte [▶] ▶ ⏸ dont le rendu changeait d'une police à l'autre.

function Svg({ size = 15, children }: { size?: number; children: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export const PlaybackIcon = {
  line: (size?: number) => (
    <Svg size={size}>
      <path d="M4.2 2.5H2.2v11h2M11.8 2.5h2v11h-2" {...STROKE} />
      <path
        d="M6.3 5.2v5.6c0 .4.4.6.7.4l4.2-2.8c.3-.2.3-.6 0-.8L7 4.8c-.3-.2-.7 0-.7.4z"
        fill="currentColor"
      />
    </Svg>
  ),
  play: (size?: number) => (
    <Svg size={size}>
      <path
        d="M4.5 3.1v9.8c0 .5.5.8.9.5l7.4-4.9c.4-.3.4-.8 0-1L5.4 2.6c-.4-.3-.9 0-.9.5z"
        fill="currentColor"
      />
    </Svg>
  ),
  pause: (size?: number) => (
    <Svg size={size}>
      <rect x="3.6" y="3" width="3" height="10" rx=".9" fill="currentColor" />
      <rect x="9.4" y="3" width="3" height="10" rx=".9" fill="currentColor" />
    </Svg>
  ),
  before: () => (
    <Svg size={13}>
      <path d="M2.5 3v10" {...STROKE} />
      <path d="M13 8H5.5m3-3-3 3 3 3" {...STROKE} />
    </Svg>
  ),
  after: () => (
    <Svg size={13}>
      <path d="M13.5 3v10" {...STROKE} />
      <path d="M3 8h7.5m-3-3 3 3-3 3" {...STROKE} />
    </Svg>
  ),
  first: () => (
    <Svg size={13}>
      <path d="M3 3v10" {...STROKE} />
      <path
        d="M6 4.6v6.8c0 .4.4.6.7.4l5-3.4c.3-.2.3-.6 0-.8l-5-3.4c-.3-.2-.7 0-.7.4z"
        fill="currentColor"
      />
    </Svg>
  ),
  last: () => (
    <Svg size={13}>
      <path d="M13 3v10" {...STROKE} />
      <path
        d="M3.5 4.6v6.8c0 .4.4.6.7.4l5-3.4c.3-.2.3-.6 0-.8l-5-3.4c-.3-.2-.7 0-.7.4z"
        fill="currentColor"
      />
    </Svg>
  ),
};

import type { PlaybackMode } from '../../hooks/useVideoPlayback';

export interface PlaybackButtonsProps {
  mode: PlaybackMode;
  hasMedia: boolean;
  canPlaySelection: boolean;
  onPlaySelection: () => void;
  onPlayContinuous: () => void;
  onPause: () => void;
}

/** [▶] lit la ligne (Espace, S), ▶ continue au-delà (T), ❚❚ met en pause (H). */
export function PlaybackButtons({
  mode,
  hasMedia,
  canPlaySelection,
  onPlaySelection,
  onPlayContinuous,
  onPause,
}: PlaybackButtonsProps) {
  const t = useT();
  return (
    <span className="ms-tp" role="group">
      <button
        type="button"
        className={`ms-tp__btn ms-tp__btn--primary${mode === 'selection' ? ' ms-tp__btn--on' : ''}`}
        title={t('transportControls.playSelection.title')}
        aria-label={t('transportControls.playSelection.ariaLabel')}
        disabled={!canPlaySelection}
        onClick={onPlaySelection}
      >
        {PlaybackIcon.line()}
      </button>
      <button
        type="button"
        className={`ms-tp__btn${mode === 'continuous' ? ' ms-tp__btn--on' : ''}`}
        title={t('transportControls.playContinuous')}
        aria-label={t('transportControls.playContinuous')}
        disabled={!hasMedia}
        onClick={onPlayContinuous}
      >
        {PlaybackIcon.play()}
      </button>
      <button
        type="button"
        className="ms-tp__btn"
        title={t('transportControls.pause')}
        aria-label={t('transportControls.pause')}
        disabled={!hasMedia}
        onClick={onPause}
      >
        {PlaybackIcon.pause()}
      </button>
    </span>
  );
}

function emit(name: string) {
  document.dispatchEvent(new CustomEvent(name));
}

/** 500 ms avant (Q), après (W), premières (E) et dernières (D) : mêmes évènements que les touches. */
export function HalfSecondButtons({ disabled }: { disabled: boolean }) {
  const t = useT();
  const items: [string, string, ReactNode][] = [
    [
      'ms:play-before-start',
      t('transportControls.before500'),
      <>
        {PlaybackIcon.before()}
        <i>500</i>
      </>,
    ],
    [
      'ms:play-after-end',
      t('transportControls.after500'),
      <>
        <i>500</i>
        {PlaybackIcon.after()}
      </>,
    ],
    [
      'ms:play-selection-start',
      t('transportControls.first500'),
      <>
        {PlaybackIcon.first()}
        <i>500</i>
      </>,
    ],
    [
      'ms:play-selection-end',
      t('transportControls.last500'),
      <>
        <i>500</i>
        {PlaybackIcon.last()}
      </>,
    ],
  ];
  return (
    <span className="ms-tp" role="group">
      {items.map(([event, label, body]) => (
        <button
          key={event}
          type="button"
          className="ms-tp__btn ms-tp__btn--wide"
          title={label}
          aria-label={label}
          disabled={disabled}
          onClick={() => emit(event)}
        >
          {body}
        </button>
      ))}
    </span>
  );
}
