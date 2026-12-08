import { FONT_EXTENSIONS, type FontInfo } from '@kumolys/shared';
import { useT } from '../../i18n';

/** Extensions acceptées à l'import (polices et archives zip). */
export const IMPORT_ACCEPT = [...FONT_EXTENSIONS, 'zip'].map((e) => `.${e}`).join(',');

export function isFontName(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return (FONT_EXTENSIONS as readonly string[]).includes(ext) || ext === 'zip';
}

/** Badge de provenance. */
export function SourceBadge({ font }: { font: Pick<FontInfo, 'source' | 'groupName'> }) {
  const { t } = useT();
  const label =
    font.source === 'user'
      ? t('Mes polices')
      : font.source === 'group'
        ? (font.groupName ?? t('Groupe'))
        : font.source === 'instance'
          ? t('Instance')
          : 'Kumolys';
  return <span className={`kfont-badge kfont-badge--${font.source}`}>{label}</span>;
}

/** Badge de licence. */
export function LicenceBadge({ font }: { font: Pick<FontInfo, 'licence' | 'licenceName'> }) {
  const { t } = useT();
  const label =
    font.licence === 'libre'
      ? font.licenceName || t('Libre')
      : font.licence === 'commerciale'
        ? font.licenceName
          ? t('Commerciale ({name})', { name: font.licenceName })
          : t('Commerciale')
        : font.licence === 'restreinte'
          ? t('Partage interdit')
          : t('Licence inconnue');
  return <span className={`kfont-badge kfont-licence--${font.licence}`}>{label}</span>;
}

/** Style « normal » d'une famille (pour l'aperçu). */
export function regularOf(faces: FontInfo[]): FontInfo {
  return (
    [...faces].sort(
      (a, b) =>
        Number(a.italic) - Number(b.italic) || Math.abs(a.weight - 400) - Math.abs(b.weight - 400),
    )[0] ?? faces[0]!
  );
}
