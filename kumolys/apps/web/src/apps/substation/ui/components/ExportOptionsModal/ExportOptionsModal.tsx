import { useEffect, useState } from 'react';
import type { ExportLineFilter, SubtitleFormat } from '@kumolys/subtitle-core';
import { DEFAULT_EXPORT_LINE_FILTER } from '@kumolys/subtitle-core';
import { useT } from '../../lib/i18n';

interface Props {
  /** Format choisi dans le sous-menu « Exporter » (EditorPage.tsx) — `null` quand la modale est
   *  fermée (contrôle l'affichage, comme `open` ailleurs dans ce dépôt, mais porte aussi
   *  l'information nécessaire au bouton de confirmation). */
  format: SubtitleFormat | null;
  onClose: () => void;
  onConfirm: (format: SubtitleFormat, filter: ExportLineFilter) => void;
}

/**
 * Choix des catégories de lignes à inclure à l'export (§5.2, Ajouté 28/09/2026, sur demande : «
 * à l'export dans les différents formats, pouvoir cocher pour exporter toutes les lignes, ou
 * seulement les acteurs sign/title/credits, ou les dialogues, ou les lignes commentées »).
 * S'ouvre à la place d'un export immédiat quand un format est choisi dans le sous-menu «
 * Exporter » (`AppHeader.tsx` → `EditorPage.tsx`, `handleExport`), pour LES CINQ formats
 * (ASS/SRT/VTT/XML/TTML2) — voir `matchesExportLineFilter`/`ExportLineFilter` (`@kumolys/subtitle-core`)
 * pour la logique de correspondance et `lib/importExport.ts` (`exportSubtitleFile`) pour son
 * application avant sérialisation.
 *
 * Cases à cocher INDÉPENDANTES : quatre catégories déterminées par le champ Acteur de la ligne
 * (`sign`/`title`/`credits` — valeur EXACTE du jeton, insensible à la casse ; `dialogue` pour
 * tout le reste) plus « Lignes commentées », qui n'agit lui que sur les lignes EN commentaire —
 * une ligne commentée n'est incluse que si SA catégorie ET « Lignes commentées » sont toutes deux
 * cochées (filtre combiné, décidé explicitement — voir le commentaire détaillé de
 * `matchesExportLineFilter`). « Toutes les lignes » est un simple raccourci qui coche/décoche les
 * cinq cases d'un coup ; il ne s'affiche coché que quand elles le sont TOUTES (y compris «
 * Commentées », donc décoché par défaut malgré les quatre autres cochées — voir
 * `DEFAULT_EXPORT_LINE_FILTER`).
 */
export function ExportOptionsModal({ format, onClose, onConfirm }: Props) {
  const t = useT();
  const [filter, setFilter] = useState<ExportLineFilter>(DEFAULT_EXPORT_LINE_FILTER);

  // Réinitialise au filtre par défaut à CHAQUE nouvelle ouverture (nouveau format choisi) plutôt
  // que de garder le dernier choix d'une ouverture à l'autre — un filtre restrictif oublié serait
  // sinon une source d'export silencieusement incomplet la fois suivante.
  useEffect(() => {
    if (format) setFilter(DEFAULT_EXPORT_LINE_FILTER);
  }, [format]);

  if (!format) return null;

  const allChecked =
    filter.sign &&
    filter.title &&
    filter.credits &&
    filter.dialogue &&
    filter.commented &&
    filter.empty;
  // Aucune ligne ne peut correspondre si les 4 catégories sont décochées, quel que soit l'état
  // de « Commentées » (qui ne fait que restreindre une catégorie déjà cochée, jamais en ajouter
  // une à lui seul — voir le commentaire de tête ci-dessus) : bouton de confirmation désactivé
  // dans ce cas plutôt que de laisser produire un export vide sans avertissement.
  const nothingSelected = !filter.sign && !filter.title && !filter.credits && !filter.dialogue;

  function toggle(key: keyof ExportLineFilter) {
    setFilter((prev) => ({ ...prev, [key]: !prev[key] }));
  }
  function toggleAll() {
    const next = !allChecked;
    setFilter({
      sign: next,
      title: next,
      credits: next,
      dialogue: next,
      commented: next,
      empty: next,
    });
  }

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
        style={{ padding: 16, width: 360 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{t('exportOptionsModal.title')}</h3>
        <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
          {t('exportOptionsModal.description')}
        </p>
        <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 'bold' }}>
            <input type="checkbox" checked={allChecked} onChange={toggleAll} />
            {t('exportOptionsModal.all')}
          </label>
          <hr
            style={{
              width: '100%',
              border: 'none',
              borderTop: '1px solid var(--ms-border, #444)',
              margin: '2px 0',
            }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={filter.dialogue} onChange={() => toggle('dialogue')} />
            {t('exportOptionsModal.dialogue')}
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={filter.sign} onChange={() => toggle('sign')} />
            {t('exportOptionsModal.sign')}
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={filter.title} onChange={() => toggle('title')} />
            {t('exportOptionsModal.titleCategory')}
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={filter.credits} onChange={() => toggle('credits')} />
            {t('exportOptionsModal.credits')}
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={filter.commented}
              onChange={() => toggle('commented')}
            />
            {t('exportOptionsModal.commented')}
          </label>
          {/* Lignes vides (Ajouté 05/10/2026, sur demande) : décochée par défaut, comme
              « Lignes commentées » elle restreint plutôt qu'elle n'ajoute. */}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={filter.empty} onChange={() => toggle('empty')} />
            {t('exportOptionsModal.empty')}
          </label>
        </div>
        {nothingSelected && (
          <p style={{ fontSize: 12, color: '#f88' }}>{t('exportOptionsModal.nothingSelected')}</p>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button onClick={() => onConfirm(format, filter)} disabled={nothingSelected}>
            {t('exportOptionsModal.confirm')}
          </button>
          <button onClick={onClose}>{t('exportOptionsModal.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
