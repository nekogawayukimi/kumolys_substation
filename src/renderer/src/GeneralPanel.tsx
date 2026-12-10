import { useState } from 'react';
import { useT } from '@kumolys-web/i18n';
import { setStoredAuthor, storedAuthor } from './author';

/** Préférences › Général de Kumolys SubLime (bureau et Android) : nom d'auteur. */
export function GeneralPanel({ mobile = false }: { mobile?: boolean }) {
  const { t } = useT();
  const [name, setName] = useState(storedAuthor);
  return (
    <>
      <h2>{t('Nom d’auteur')}</h2>
      <input
        className="dk-input"
        value={name}
        maxLength={80}
        onChange={(e) => {
          setName(e.target.value);
          setStoredAuthor(e.target.value);
        }}
      />
      <p className="dk-muted">
        {t(
          'Il apparaît dans l’historique des modifications. Vide : nom de la session de l’ordinateur.',
        )}
      </p>
      {!mobile && <p className="dk-muted">{t('La langue se choisit dans Affichage › Langue.')}</p>}
    </>
  );
}
