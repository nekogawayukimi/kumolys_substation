import { pickFace } from '@kumolys/shared';
import { fontsApi } from '../../../api';
import { reloadFonts } from '../../../fonts/library';
import { N_ } from '../../../i18n';
import type { CatalogFace, FontOrigin } from './catalog';

export const ORIGIN_LABELS: Record<Exclude<FontOrigin, 'group'>, string> = {
  attached: N_('Intégrées au sous-titre'),
  user: N_('Mes polices'),
  instance: N_('Toute l’instance'),
  builtin: N_('Fournies par Kumolys'),
  local: N_('Sur cet ordinateur'),
};

/** Ce que remplacent les polices fournies (substituts libres). */
export const REPLACES: Record<string, string> = {
  'liberation sans': 'Arial',
  'liberation serif': 'Times New Roman',
};

export interface FontSection {
  key: string;
  origin: FontOrigin;
  /** Nom du groupe pour une section de groupe. */
  groupName?: string;
  families: { family: string; face: CatalogFace }[];
}

/** Familles du catalogue rangées par provenance (une famille une fois par section). */
export function sections(catalog: CatalogFace[]): FontSection[] {
  const out = new Map<string, FontSection & { faces: Map<string, CatalogFace[]> }>();
  for (const face of catalog) {
    const key = `${face.origin}:${face.groupName ?? ''}`;
    let s = out.get(key);
    if (!s) {
      s = { key, origin: face.origin, families: [], faces: new Map() };
      if (face.groupName) s.groupName = face.groupName;
      out.set(key, s);
    }
    const fam = face.family.toLowerCase();
    s.faces.set(fam, [...(s.faces.get(fam) ?? []), face]);
  }
  return [...out.values()].map(({ faces, ...s }) => ({
    ...s,
    families: [...faces.values()]
      .map((list) => ({
        family: list[0].family,
        face: pickFace(list, list[0].family, false, false) ?? list[0],
      }))
      .sort((a, b) => a.family.localeCompare(b.family)),
  }));
}

/** Ajoute une police de l'ordinateur à Mes polices (Kumolys Polices). */
export async function addToMyFonts(bytes: Uint8Array, name: string): Promise<number> {
  const analysis = await fontsApi.analyze(new Blob([bytes.slice().buffer]), name);
  const items = analysis.items.filter((i) => i.font && !i.duplicateOf);
  if (!items.length) return 0;
  const res = await fontsApi.commit({
    token: analysis.token,
    target: { kind: 'user' },
    confirmShare: [],
    actions: analysis.items.map((i) => ({
      index: i.index,
      action: i.font && !i.duplicateOf ? 'add' : 'skip',
    })),
  });
  await reloadFonts();
  return res.added.length;
}
