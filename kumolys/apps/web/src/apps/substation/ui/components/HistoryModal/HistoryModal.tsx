import type { SubtitleLine } from '@kumolys/subtitle-core';
import { HistoryPanel } from '../HistoryPanel/HistoryPanel';
import { useT } from '../../lib/i18n';

interface Props {
  open: boolean;
  line: SubtitleLine | null;
  onClose: () => void;
}

/**
 * Historique d'une ligne, en fenêtre modale défilante (Implémenté 12/09/2026, voir
 * docs/CAHIER_DES_CHARGES.md §5.13) — remplace l'ancien panneau repliable en ligne dans
 * `LineEditor`, plus confortable pour les lignes à l'historique long.
 */
export function HistoryModal({ open, line, onClose }: Props) {
  const t = useT();
  if (!open || !line) return null;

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
      onClick={onClose}
    >
      <div
        className="ms-panel"
        style={{
          padding: 16,
          width: 480,
          maxHeight: '75vh',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>{t('historyModal.title', { index: line.index })}</h3>
          <button type="button" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
        <div style={{ overflowY: 'auto', marginTop: 8 }}>
          <HistoryPanel line={line} />
        </div>
      </div>
    </div>
  );
}
