import { useEffect, useSyncExternalStore } from 'react';
import {
  BUILTIN_FONTS,
  FONT_SOURCE_ORDER,
  type FontInfo,
  type FontsListResponse,
} from '@kumolys/shared';
import { fontsApi } from '../api';
import { realtime } from '../realtime';

/**
 * Bibliothèque de polices de la personne connectée (Kumolys Fonts), partagée par toutes
 * les apps de la page : chargée une fois, rechargée quand le serveur annonce un changement
 * (`fonts:changed`, import d'un membre du groupe par exemple).
 */
interface State {
  data: FontsListResponse | null;
  error: string;
}

let state: State = { data: null, error: '' };
/** Polices fournies absentes de cet hôte (app pour ordinateur : Kozuka n'y est pas livrée). */
const excluded = new Set<string>();

/**
 * Retire des polices fournies celles que l'hôte ne sert pas (identifiants « b:<clé> » ou
 * clés seules) : elles sont alors cherchées dans la bibliothèque ou sur l'ordinateur.
 */
export function excludeBuiltinFonts(keys: string[]): void {
  for (const k of keys) excluded.add(k.startsWith('b:') ? k : `b:${k}`);
}

/** Adresse d'une police fournie que l'hôte ne sert pas. */
export function isExcludedBuiltinUrl(url: string): boolean {
  return BUILTIN_FONTS.some((f) => excluded.has(f.id) && f.url === url);
}

function withoutExcluded(data: FontsListResponse): FontsListResponse {
  if (!excluded.size) return data;
  return { ...data, fonts: data.fonts.filter((f) => !excluded.has(f.id)) };
}
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;
let watching = false;

function emit(next: State): void {
  state = next;
  for (const l of listeners) l();
}

/** Polices fournies seules (sans serveur joignable : app pour ordinateur hors ligne, tests). */
export function builtinOnly(): FontsListResponse {
  return withoutExcluded({
    fonts: BUILTIN_FONTS.map((f) => ({ ...f, enabled: true, canManage: false })),
    usage: { bytes: 0, quota: 0 },
    groups: [],
    canManageInstance: false,
    settings: { userQuotaMb: 0, groupQuotaMb: 0, maxFileMb: 50, allowUnfreeShare: true },
    collections: [],
    familyUsage: {},
    trash: [],
  });
}

/** (Re)charge la liste depuis le serveur. */
export function reloadFonts(): Promise<void> {
  loading = fontsApi
    .list()
    .then((data) => emit({ data: withoutExcluded(data), error: '' }))
    .catch((err: unknown) => {
      emit({
        data: state.data ?? builtinOnly(),
        error: err instanceof Error ? err.message : String(err),
      });
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

function watch(): void {
  if (watching) return;
  const s = realtime();
  if (!s) return;
  watching = true;
  s.on('fonts:changed', () => void reloadFonts());
  // Reconnexion : des changements ont pu être manqués.
  s.on('connect', () => {
    if (state.data) void reloadFonts();
  });
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** La bibliothèque, chargée au premier appel ; `null` tant qu'elle n'est pas arrivée. */
export function useFontLibrary(): State {
  const current = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    watch();
    if (!state.data && !loading) void reloadFonts();
  }, []);
  return current;
}

/** Charge la bibliothèque une fois (hors composant React). */
export async function fontLibrary(): Promise<FontsListResponse> {
  watch();
  if (!state.data) await (loading ?? reloadFonts());
  return state.data ?? builtinOnly();
}

/** Polices actives, dans l'ordre de recherche (mes polices, groupes, instance, fournies). */
export function activeFonts(data: FontsListResponse | null): FontInfo[] {
  const list = (data ?? builtinOnly()).fonts.filter((f) => f.enabled);
  return [...list].sort(
    (a, b) => FONT_SOURCE_ORDER.indexOf(a.source) - FONT_SOURCE_ORDER.indexOf(b.source),
  );
}

/** Familles distinctes, chacune avec ses styles, dans l'ordre de recherche. */
export function families(fonts: FontInfo[]): { family: string; faces: FontInfo[] }[] {
  const map = new Map<string, FontInfo[]>();
  for (const f of fonts) {
    const key = f.family.toLowerCase();
    map.set(key, [...(map.get(key) ?? []), f]);
  }
  return [...map.values()].map((faces) => ({ family: faces[0]!.family, faces }));
}

const registered = new Map<string, FontFace>();

/**
 * Déclare les polices au navigateur pour les afficher (aperçus, éditeurs). `alias` donne à
 * chaque police un nom propre (`kumolys-font-<id>`) pour les aperçus ; sinon elles gardent
 * leur nom de famille, avec graisse et italique, pour être choisies par leur nom en CSS.
 */
export function registerFontFaces(fonts: FontInfo[], alias: boolean): void {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  for (const f of fonts) {
    const key = `${alias ? 'a' : 'f'}:${f.id}:${f.url}`;
    if (registered.has(key)) continue;
    const face = new FontFace(alias ? previewFamily(f) : f.family, `url("${f.url}")`, {
      weight: String(f.weight),
      style: f.italic ? 'italic' : 'normal',
      display: 'swap',
    });
    registered.set(key, face);
    document.fonts.add(face);
    // Les aperçus se chargent à l'affichage ; une police illisible reste en repli.
    if (!alias) face.load().catch(() => undefined);
  }
}

/** Nom CSS de l'aperçu d'une police. */
export function previewFamily(f: Pick<FontInfo, 'id'>): string {
  return `kumolys-font-${f.id.replace(/[^a-z0-9-]/gi, '-')}`;
}

/** Valeur CSS `font-family` d'une famille de la bibliothèque, avec repli. */
export function cssFamily(family: string, fallback = 'sans-serif'): string {
  return `"${family.replace(/["\\]/g, '')}", ${fallback}`;
}
