import { useContext } from 'react';
import type { SubtitleStyle } from '@kumolys/subtitle-core';
import { useT } from '../../../i18n';
import { SubstationContext } from '../SubstationContext';
import { findFace, substituteFor } from './catalog';
import { useFontCatalog } from './localFonts';

/** ⚠ à côté d'un style dont la police est introuvable, avec sa remplaçante (comme Aegisub). */
export function MissingFontMark({ style }: { style: SubtitleStyle }) {
  const { t } = useT();
  const env = useContext(SubstationContext);
  const { catalog, ready } = useFontCatalog(env?.reader.fonts());
  if (!ready || !style.fontName.trim()) return null;
  if (findFace(catalog, style.fontName, style.bold, style.italic)) return null;
  return (
    <span
      className="ssf-missing"
      title={t('« {name} » est introuvable : sur la vidéo, le texte s’affiche en {other}.', {
        name: style.fontName,
        other: substituteFor(style.fontName),
      })}
    >
      {' '}
      ⚠
    </span>
  );
}
