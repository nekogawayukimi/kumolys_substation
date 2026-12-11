// « Gérer les scripts… » dans l'éditeur, pour les hôtes sans fenêtre de préférences
// (Kumolys SubLime et Substation sur Android) : mêmes onglets que Préférences › Scripts.

import type { HostScripts } from '../../../lua/hostScripts';
import { useT } from '../../lib/i18n';
import { ScriptsSettings } from './ScriptsSettings';

export function ScriptsManagerModal({ host, onClose }: { host: HostScripts; onClose: () => void }) {
  const t = useT();
  return (
    <div className="ms-modal-backdrop" onClick={onClose}>
      <div
        className="ms-panel ms-scripts-manager"
        role="dialog"
        aria-label={t('scripts.settings.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="ms-scripts-manager__head">
          <h3>{t('scripts.settings.title')}</h3>
          <button type="button" className="kh-btn" onClick={onClose}>
            {t('scripts.run.close')}
          </button>
        </div>
        <ScriptsSettings host={host} />
      </div>
    </div>
  );
}
