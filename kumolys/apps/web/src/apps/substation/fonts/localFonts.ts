import { useEffect, useMemo, useState } from 'react';
import type { AssAttachment } from '@kumolys/subtitle-core';
import { activeFonts, useFontLibrary } from '../../../fonts/library';
import { substationHost, type HostLocalFont } from '../hostServices';
import { attachedFaces, buildCatalog, libraryFaces, localFaces, type CatalogFace } from './catalog';

interface QueriedFont {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  blob(): Promise<Blob>;
}

type QueryLocalFonts = () => Promise<QueriedFont[]>;

function queryFn(): QueryLocalFonts | null {
  const q = (window as unknown as { queryLocalFonts?: QueryLocalFonts }).queryLocalFonts;
  return typeof q === 'function' ? q.bind(window) : null;
}

const WEIGHTS: [RegExp, number][] = [
  [/thin|hairline/, 100],
  [/extra ?light|ultra ?light/, 200],
  [/light/, 300],
  [/medium/, 500],
  [/semi ?bold|demi ?bold/, 600],
  [/extra ?bold|ultra ?bold/, 800],
  [/black|heavy/, 900],
  [/bold/, 700],
];

function weightOf(style: string): number {
  const s = style.toLowerCase();
  for (const [re, w] of WEIGHTS) if (re.test(s)) return w;
  return 400;
}

let cached: Promise<HostLocalFont[]> | null = null;

/**
 * Polices de l'ordinateur : par l'app pour ordinateur, sinon par le navigateur seulement s'il
 * l'a déjà autorisé (jamais de demande d'autorisation surprise depuis une liste).
 */
export function loadLocalFonts(): Promise<HostLocalFont[]> {
  cached ??= (async () => {
    const host = substationHost().fonts;
    if (host) return host.list().catch(() => []);
    const query = queryFn();
    if (!query) return [];
    try {
      const state = await navigator.permissions?.query({ name: 'local-fonts' as PermissionName });
      if (state && state.state !== 'granted') return [];
      return (await query()).map((f) => ({
        key: f.postscriptName,
        family: f.family,
        fullName: f.fullName,
        postscriptName: f.postscriptName,
        weight: weightOf(f.style),
        italic: /italic|oblique/i.test(f.style),
      }));
    } catch {
      return [];
    }
  })();
  return cached;
}

export async function readLocalFont(key: string): Promise<Uint8Array> {
  const host = substationHost().fonts;
  if (host) return host.read(key);
  const query = queryFn();
  const found = query ? (await query()).find((f) => f.postscriptName === key) : undefined;
  if (!found) throw new Error('Police introuvable sur cet ordinateur.');
  return new Uint8Array(await (await found.blob()).arrayBuffer());
}

const WEIGHT_NUMBERS: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};

/**
 * Police de l'ordinateur demandée par le rendu ASS (nom en minuscules, graisse en mot) :
 * octets du fichier, ou rien si elle n'y est pas.
 */
export async function localFontBytes(
  family: string,
  weight = 'regular',
): Promise<Uint8Array | undefined> {
  const name = family.trim().toLowerCase();
  const fonts = await loadLocalFonts();
  const same = fonts.filter(
    (f) => f.family.toLowerCase() === name || f.fullName.toLowerCase() === name,
  );
  if (!same.length) return undefined;
  const want = WEIGHT_NUMBERS[weight] ?? 400;
  const best = [...same].sort(
    (a, b) =>
      Number(a.italic) * 1000 +
      Math.abs(a.weight - want) -
      (Number(b.italic) * 1000 + Math.abs(b.weight - want)),
  )[0];
  try {
    return await readLocalFont(best.key);
  } catch {
    return undefined;
  }
}

/** Catalogue complet pour l'éditeur : jointes au script, bibliothèque, ordinateur. */
export function useFontCatalog(attachments: AssAttachment[] | undefined): {
  catalog: CatalogFace[];
  ready: boolean;
} {
  const { data } = useFontLibrary();
  const [local, setLocal] = useState<HostLocalFont[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadLocalFonts().then((l) => alive && setLocal(l));
    return () => {
      alive = false;
    };
  }, []);
  const catalog = useMemo(() => {
    const host = substationHost().fonts;
    const src = host?.sources() ?? { attached: true, cloud: true, builtin: true };
    const lib = activeFonts(data).filter((f) => (f.source === 'builtin' ? src.builtin : src.cloud));
    return buildCatalog(
      src.attached ? attachedFaces(attachments) : [],
      libraryFaces(lib),
      localFaces(local ?? []),
      host?.preferLocal() ?? false,
    );
  }, [attachments, data, local]);
  return { catalog, ready: data !== null && local !== null };
}
