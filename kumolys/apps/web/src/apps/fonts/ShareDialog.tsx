import { useState } from 'react';
import type { FontInfo, FontsListResponse, FontTarget } from '@kumolys/shared';
import { fontsApi } from '../../api';
import { useT } from '../../i18n';

/** Partager une police (tous ses styles) avec un groupe ou toute l'instance, ou la reprendre. */
export function ShareDialog({
  faces,
  library,
  onClose,
}: {
  faces: FontInfo[];
  library: FontsListResponse;
  onClose: (done: boolean) => void;
}) {
  const { t } = useT();
  const first = faces[0]!;
  const firstGroup = library.groups[0];
  const [target, setTarget] = useState<FontTarget>(
    firstGroup ? { kind: 'group', groupId: firstGroup.id } : { kind: 'user' },
  );
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const restricted = faces.some((f) => f.licence === 'restreinte');
  const unfree = faces.some((f) => f.licence !== 'libre');
  const sharing = target.kind !== 'user';
  const blocked =
    sharing && (restricted || (unfree && (!confirmed || !library.settings.allowUnfreeShare)));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      for (const f of faces) await fontsApi.move(f.id, target, confirmed);
      onClose(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const same = (a: FontTarget, f: FontInfo) =>
    (a.kind === 'user' && f.source === 'user') ||
    (a.kind === 'instance' && f.source === 'instance') ||
    (a.kind === 'group' && f.groupId === a.groupId);

  return (
    <div className="kfont-modal" role="dialog" aria-modal="true">
      <div className="kfont-modal-card">
        <h2>{t('Partager « {name} »', { name: first.family })}</h2>
        <fieldset className="kfont-targets">
          <legend>{t('Ranger dans')}</legend>
          <label>
            <input
              type="radio"
              checked={target.kind === 'user'}
              onChange={() => setTarget({ kind: 'user' })}
            />
            {t('Mes polices (moi seul)')}
          </label>
          {library.groups.map((g) => (
            <label key={g.id}>
              <input
                type="radio"
                checked={target.kind === 'group' && target.groupId === g.id}
                onChange={() => setTarget({ kind: 'group', groupId: g.id })}
              />
              {t('Groupe {name}', { name: g.name })}
            </label>
          ))}
          {library.canManageInstance && (
            <label>
              <input
                type="radio"
                checked={target.kind === 'instance'}
                onChange={() => setTarget({ kind: 'instance' })}
              />
              {t('Toute l’instance')}
            </label>
          )}
        </fieldset>
        {sharing && restricted && (
          <p className="kfont-bad">{t('La licence de cette police interdit de la partager.')}</p>
        )}
        {sharing && unfree && !restricted && library.settings.allowUnfreeShare && (
          <label className="kfont-warn">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {t(
              'J’ai le droit de partager « {name} » (licence d’entreprise, accord de l’éditeur…).',
              {
                name: first.family,
              },
            )}
          </label>
        )}
        {sharing && unfree && !restricted && !library.settings.allowUnfreeShare && (
          <p className="kfont-bad">
            {t('L’administration n’autorise pas le partage des polices sans licence libre.')}
          </p>
        )}
        {error && <p className="kfont-error">{error}</p>}
        <div className="kfont-modal-actions">
          <button type="button" className="kfont-btn" onClick={() => onClose(false)}>
            {t('Annuler')}
          </button>
          <button
            type="button"
            className="kfont-btn kfont-btn--primary"
            disabled={busy || blocked || faces.every((f) => same(target, f))}
            onClick={() => void save()}
          >
            {t('Partager')}
          </button>
        </div>
      </div>
    </div>
  );
}
