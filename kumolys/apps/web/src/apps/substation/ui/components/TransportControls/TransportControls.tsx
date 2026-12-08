import type { PlaybackMode } from '../../hooks/useVideoPlayback';
import { useT } from '../../lib/i18n';
import { HalfSecondButtons, PlaybackButtons } from '../PlaybackButtons/PlaybackButtons';

interface Props {
  mode: PlaybackMode;
  hasVideo: boolean;
  canPlaySelection: boolean;
  onPlaySelection: () => void;
  onPlayContinuous: () => void;
  onPause: () => void;
  preRollMs: number;
  onPreRollChange: (ms: number) => void;
  /** Lead-in/lead-out (ms, §5.15, Ajouté 16/09/2026) : valeurs appliquées par les touches C/V
   *  au brouillon de calage de la ligne sélectionnée — voir useKeyboardShortcuts.ts/EditorPage.tsx. */
  leadInMs: number;
  onLeadInChange: (ms: number) => void;
  leadOutMs: number;
  onLeadOutChange: (ms: number) => void;
  autoSeek: boolean;
  onToggleAutoSeek: (v: boolean) => void;
  waveformAutoFollow: boolean;
  onToggleWaveformAutoFollow: (v: boolean) => void;
}

// Contrôles de lecture (§5.4) : créneau (ligne sélectionnée, avec pré-roll), continue, pause,
// auto-placement de la tête de lecture à la sélection, et auto-placement (défilement) de la
// waveform pendant la lecture (§5.5, Ajouté 13/09/2026, sur demande) — câblés dans EditorPage.
// Libellés retirés des boutons/du champ pré-roll (Retiré 13/09/2026, sur demande, même
// traitement que LineEditor §5.7) : affichés uniquement en tooltip au survol (`title`), plus
// `aria-label` pour les lecteurs d'écran — sauf la case Auto-placement, qui garde son libellé
// visible. Des crochets encadrent le symbole ▶ du bouton Créneau (Ajouté 13/09/2026, sur
// demande) pour le distinguer visuellement de Continue, les deux boutons n'ayant plus de texte
// pour les différencier autrement.
export function TransportControls({
  mode,
  hasVideo,
  canPlaySelection,
  onPlaySelection,
  onPlayContinuous,
  onPause,
  preRollMs,
  onPreRollChange,
  leadInMs,
  onLeadInChange,
  leadOutMs,
  onLeadOutChange,
  autoSeek,
  onToggleAutoSeek,
  waveformAutoFollow,
  onToggleWaveformAutoFollow,
}: Props) {
  const t = useT();
  return (
    <div
      style={{
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        padding: '4px 8px',
        flexWrap: 'wrap',
      }}
    >
      <PlaybackButtons
        mode={mode}
        hasMedia={hasVideo}
        canPlaySelection={canPlaySelection}
        onPlaySelection={onPlaySelection}
        onPlayContinuous={onPlayContinuous}
        onPause={onPause}
      />
      <HalfSecondButtons disabled={!canPlaySelection} />
      <input
        type="number"
        value={preRollMs}
        onChange={(e) => onPreRollChange(Number(e.target.value) || 0)}
        style={{ width: 64 }}
        title={t('transportControls.preRoll')}
        aria-label={t('transportControls.preRoll')}
      />
      <input
        type="number"
        min={0}
        value={leadInMs}
        onChange={(e) => onLeadInChange(Number(e.target.value) || 0)}
        style={{ width: 64 }}
        title={t('transportControls.leadIn')}
        aria-label={t('transportControls.leadIn')}
      />
      <input
        type="number"
        min={0}
        value={leadOutMs}
        onChange={(e) => onLeadOutChange(Number(e.target.value) || 0)}
        style={{ width: 64 }}
        title={t('transportControls.leadOut')}
        aria-label={t('transportControls.leadOut')}
      />
      <label
        style={{
          marginLeft: 'auto',
          fontSize: 12,
          color: 'var(--ms-text-muted)',
          display: 'flex',
          gap: 4,
        }}
      >
        <input
          type="checkbox"
          checked={autoSeek}
          onChange={(e) => onToggleAutoSeek(e.target.checked)}
        />{' '}
        {t('transportControls.autoSeek')}
      </label>
      <label style={{ fontSize: 12, color: 'var(--ms-text-muted)', display: 'flex', gap: 4 }}>
        <input
          type="checkbox"
          checked={waveformAutoFollow}
          onChange={(e) => onToggleWaveformAutoFollow(e.target.checked)}
        />{' '}
        {t('transportControls.waveformAutoFollow')}
      </label>
    </div>
  );
}
