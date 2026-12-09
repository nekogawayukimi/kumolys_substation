import * as Y from 'yjs';
import {
  type AssAttachment,
  createBlankLine,
  DEFAULT_CPS_SETTINGS,
  DEFAULT_PROJECT_STYLES,
  type CpsSettings,
  type FrameRate,
  type HistoryEntry,
  type ScriptInfo,
  type SubtitleLine,
  type SubtitleProject,
  type SubtitleStyle,
  type TimeUnit,
} from '@kumolys/subtitle-core';
import type { AssProjectSection } from '@kumolys/subtitle-formats';

/**
 * Projet Substation dans un document Yjs (co-édition sans verrou).
 *
 * - `meta` (Y.Map) : nom, cadence, unité de temps, réglages CPS, lien vidéo ;
 * - `scriptInfo` (Y.Map) : en-tête [Script Info] ;
 * - `styles` (Y.Array de Y.Map) : un style par élément, champ par champ ;
 * - `fonts` (Y.Map) : polices jointes au script (section ASS [Fonts]), nom → données encodées ;
 * - `lines` (Y.Array de Y.Map) : une ligne par élément ; `text` est un Y.Text (deux
 *   personnes peuvent taper dans la même ligne en même temps), `history` un Y.Array.
 *
 * L'ordre du tableau `lines` est celui des insertions et ne change jamais : l'ordre
 * affiché (et `index`) est chronologique, recalculé à la lecture comme le faisait
 * `renumberLines` dans Moetomo. Ainsi, recaler une ligne ne la déplace pas dans le
 * document et ne perd aucune modification faite en même temps par quelqu'un d'autre.
 */

export type ProjectMeta = {
  name: string;
  frameRate: FrameRate;
  defaultTimeUnit: TimeUnit;
  cpsSettings: CpsSettings;
  videoUrl?: string;
  /** Vidéo choisie dans Kumolys : espace et chemin (pour l'écrire relative au .ass). */
  videoPath?: { space: string; path: string };
  /** Section projet du fichier .ass ([Aegisub Project Garbage]), telle que lue. */
  assProject?: AssProjectSection;
  /** Ligne active d'après cette section (identifiant de ligne). */
  assActiveLineId?: string;
};

/** Origine des modifications locales (suivies par le Y.UndoManager de la session). */
export const LOCAL = 'substation-local';
/**
 * Remplissage du document depuis le fichier à l'ouverture : ce n'est pas une modification
 * (ni enregistrement automatique, ni « Modifications non enregistrées », ni annulation).
 */
export const SEED = 'substation-seed';

const LINE_SCALARS = [
  'id',
  'startMs',
  'endMs',
  'styleId',
  'actor',
  'effect',
  'layer',
  'marginL',
  'marginR',
  'marginV',
  'isComment',
  'note',
] as const;

export function linesArray(doc: Y.Doc): Y.Array<Y.Map<unknown>> {
  return doc.getArray<Y.Map<unknown>>('lines');
}
export function stylesArray(doc: Y.Doc): Y.Array<Y.Map<unknown>> {
  return doc.getArray<Y.Map<unknown>>('styles');
}
export function metaMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('meta');
}
export function scriptInfoMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('scriptInfo');
}
export function fontsMap(doc: Y.Doc): Y.Map<string> {
  return doc.getMap<string>('fonts');
}

// ---- écriture

function lineToMap(line: SubtitleLine): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  for (const key of LINE_SCALARS) {
    const value = line[key];
    if (value !== undefined) map.set(key, value);
  }
  map.set('text', new Y.Text(line.text));
  const history = new Y.Array<HistoryEntry>();
  history.push(line.history ?? []);
  map.set('history', history);
  return map;
}

function styleToMap(style: SubtitleStyle): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(style)) map.set(k, v);
  return map;
}

/** Remplace un Y.Text par une nouvelle valeur avec le plus petit changement possible. */
export function setText(ytext: Y.Text, next: string): void {
  const prev = ytext.toJSON();
  if (prev === next) return;
  let start = 0;
  const max = Math.min(prev.length, next.length);
  while (start < max && prev.charCodeAt(start) === next.charCodeAt(start)) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (
    endPrev > start &&
    endNext > start &&
    prev.charCodeAt(endPrev - 1) === next.charCodeAt(endNext - 1)
  ) {
    endPrev--;
    endNext--;
  }
  if (endPrev > start) ytext.delete(start, endPrev - start);
  if (endNext > start) ytext.insert(start, next.slice(start, endNext));
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'object' && typeof b === 'object' && a && b)
    return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

/** Applique à une ligne existante les champs qui diffèrent. */
function patchLine(map: Y.Map<unknown>, changes: Partial<SubtitleLine>): void {
  for (const key of LINE_SCALARS) {
    if (key === 'id' || !(key in changes)) continue;
    const value = changes[key];
    if (value === undefined) {
      if (map.has(key)) map.delete(key);
    } else if (!sameValue(map.get(key), value)) map.set(key, value);
  }
  if (changes.text !== undefined) {
    const ytext = map.get('text');
    if (ytext instanceof Y.Text) setText(ytext, changes.text);
    else map.set('text', new Y.Text(changes.text));
  }
  if (changes.history !== undefined) {
    let history = map.get('history');
    if (!(history instanceof Y.Array)) {
      history = new Y.Array<HistoryEntry>();
      map.set('history', history);
    }
    const yh = history as Y.Array<HistoryEntry>;
    const current = yh.toArray();
    const next = changes.history;
    // Cas courant : des entrées ajoutées à la fin (les autres ont pu en ajouter aussi).
    // Un tableau vide purge l'historique ; sinon on ne fait qu'ajouter, pour ne jamais
    // perdre une entrée ajoutée par quelqu'un d'autre pendant ce temps.
    if (next.length === 0) {
      if (yh.length > 0) yh.delete(0, yh.length);
      return;
    }
    const known = new Set(current.map((h) => h.id));
    const added = next.filter((h) => !known.has(h.id));
    if (added.length > 0) yh.push(added);
  }
}

/**
 * Écrit un projet complet dans un document vide (remplissage à partir du fichier).
 * Un fichier sans aucune ligne (nouveau .ass, .srt ou .vtt créé depuis Fichiers) reçoit
 * une première ligne vierge de 0 à 2 s, comme dans Aegisub, pour qu'on puisse taper
 * tout de suite.
 */
export function writeProject(
  doc: Y.Doc,
  project: Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines' | 'fonts'> &
    Partial<ProjectMeta>,
  author = '',
  origin: string = LOCAL,
): void {
  doc.transact(() => {
    const meta = metaMap(doc);
    meta.set('name', project.name ?? project.scriptInfo.title ?? '');
    meta.set('frameRate', project.frameRate ?? { numerator: 24000, denominator: 1001 });
    meta.set('defaultTimeUnit', project.defaultTimeUnit ?? 'time');
    meta.set('cpsSettings', project.cpsSettings ?? DEFAULT_CPS_SETTINGS);
    if (project.videoUrl) meta.set('videoUrl', project.videoUrl);
    if (project.videoPath) meta.set('videoPath', project.videoPath);
    if (project.assProject) meta.set('assProject', project.assProject);
    if (project.assActiveLineId) meta.set('assActiveLineId', project.assActiveLineId);
    const info = scriptInfoMap(doc);
    for (const [k, v] of Object.entries(project.scriptInfo)) info.set(k, v);
    for (const f of project.fonts ?? []) fontsMap(doc).set(f.name, f.data);
    const styles = project.styles.length > 0 ? project.styles : DEFAULT_PROJECT_STYLES;
    stylesArray(doc).push(styles.map(styleToMap));
    const lines =
      project.lines.length > 0
        ? project.lines
        : [{ ...createBlankLine(null, styles[0]?.id ?? '', author), index: 1 }];
    linesArray(doc).push(lines.map(lineToMap));
  }, origin);
}

/**
 * Applique un nouveau tableau de lignes (fusion, duplication, suppression, import,
 * retiming en masse…) : seules les différences sont écrites, ligne par ligne et
 * champ par champ, pour que les modifications des autres faites en même temps sur
 * d'autres lignes ou d'autres champs soient gardées.
 *
 * `base` est le projet à partir duquel `next` a été calculé (ce que voyait l'éditeur) :
 * avec lui, la fusion se fait à trois. Seuls les champs que l'éditeur a réellement
 * changés par rapport à `base` sont écrits, seules les lignes de `base` absentes de
 * `next` sont supprimées, et une ligne ajoutée entre-temps par quelqu'un d'autre reste.
 */
export function applyLines(doc: Y.Doc, next: SubtitleLine[], base?: SubtitleLine[]): void {
  const before = base ? new Map(base.map((l) => [l.id, l])) : null;
  doc.transact(() => {
    const arr = linesArray(doc);
    const wanted = new Map(next.map((l) => [l.id, l]));
    // Suppressions (et doublons d'identifiant), de la fin vers le début.
    const existing = new Set<string>();
    for (let i = arr.length - 1; i >= 0; i--) {
      const id = arr.get(i).get('id') as string;
      const removed = !wanted.has(id) && (!before || before.has(id));
      if (removed || existing.has(id)) arr.delete(i, 1);
      else existing.add(id);
    }
    // Modifications.
    arr.forEach((map) => {
      const line = wanted.get(map.get('id') as string);
      if (!line) return;
      const old = before?.get(line.id);
      if (old === line) return;
      patchLine(map, old ? changedFields(old, line) : line);
    });
    // Ajouts.
    const added = next.filter((l) => !existing.has(l.id) && !before?.has(l.id));
    if (added.length > 0) arr.push(added.map(lineToMap));
  }, LOCAL);
}

/** Les champs de `next` qui diffèrent de `old`. */
function changedFields(old: SubtitleLine, next: SubtitleLine): Partial<SubtitleLine> {
  const out: Partial<SubtitleLine> = {};
  for (const key of Object.keys(next) as (keyof SubtitleLine)[]) {
    if (key === 'history') {
      if (next.history !== old.history) out.history = next.history;
    } else if (!sameValue(old[key], next[key])) {
      (out as Record<string, unknown>)[key] = next[key];
    }
  }
  // Champ optionnel retiré.
  for (const key of Object.keys(old) as (keyof SubtitleLine)[])
    if (!(key in next)) (out as Record<string, unknown>)[key] = undefined;
  return out;
}

/** Modifie une seule ligne (édition dans la grille ou la barre d'édition). */
export function updateLineInDoc(doc: Y.Doc, lineId: string, changes: Partial<SubtitleLine>): void {
  doc.transact(() => {
    const map = findLine(doc, lineId);
    if (map) patchLine(map, changes);
  }, LOCAL);
}

export function findLine(doc: Y.Doc, lineId: string): Y.Map<unknown> | undefined {
  for (const map of linesArray(doc)) if (map.get('id') === lineId) return map;
  return undefined;
}

/** Remplace les styles (gestionnaire de styles, import). */
export function applyStyles(doc: Y.Doc, styles: SubtitleStyle[]): void {
  doc.transact(() => {
    const arr = stylesArray(doc);
    const wanted = new Map(styles.map((s) => [s.id, s]));
    const existing = new Map<string, Y.Map<unknown>>();
    for (let i = arr.length - 1; i >= 0; i--) {
      const map = arr.get(i);
      const id = map.get('id') as string;
      if (!wanted.has(id) || existing.has(id)) arr.delete(i, 1);
      else existing.set(id, map);
    }
    for (const style of styles) {
      const map = existing.get(style.id);
      if (!map) continue;
      for (const [k, v] of Object.entries(style)) if (!sameValue(map.get(k), v)) map.set(k, v);
    }
    // Les nouveaux styles prennent leur place dans l'ordre demandé.
    styles.forEach((style, i) => {
      if (!existing.has(style.id)) arr.insert(Math.min(i, arr.length), [styleToMap(style)]);
    });
  }, LOCAL);
}

export function applyScriptInfo(doc: Y.Doc, info: ScriptInfo): void {
  doc.transact(() => {
    const map = scriptInfoMap(doc);
    for (const [k, v] of Object.entries(info)) if (!sameValue(map.get(k), v)) map.set(k, v);
  }, LOCAL);
}

/** Ajoute (ou remplace, à nom égal) des polices jointes ; `remove` en retire par nom. */
export function applyFonts(doc: Y.Doc, add: AssAttachment[], remove: string[] = []): void {
  doc.transact(() => {
    const map = fontsMap(doc);
    for (const name of remove) map.delete(name);
    for (const f of add) if (map.get(f.name) !== f.data) map.set(f.name, f.data);
  }, LOCAL);
}

export function applyMeta(doc: Y.Doc, patch: Partial<ProjectMeta>): void {
  doc.transact(() => {
    const map = metaMap(doc);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) map.delete(k);
      else if (!sameValue(map.get(k), v)) map.set(k, v);
    }
  }, LOCAL);
}

// ---- lecture

function readLine(map: Y.Map<unknown>): Omit<SubtitleLine, 'index'> {
  const text = map.get('text');
  const history = map.get('history');
  const line: Omit<SubtitleLine, 'index'> = {
    id: map.get('id') as string,
    startMs: (map.get('startMs') as number) ?? 0,
    endMs: (map.get('endMs') as number) ?? 0,
    styleId: (map.get('styleId') as string) ?? 'Default',
    actor: (map.get('actor') as string) ?? '',
    layer: (map.get('layer') as number) ?? 0,
    marginL: (map.get('marginL') as number) ?? 0,
    marginR: (map.get('marginR') as number) ?? 0,
    marginV: (map.get('marginV') as number) ?? 0,
    text: text instanceof Y.Text ? text.toJSON() : typeof text === 'string' ? text : '',
    isComment: (map.get('isComment') as boolean) ?? false,
    history: history instanceof Y.Array ? (history.toArray() as HistoryEntry[]) : [],
  };
  const note = map.get('note');
  if (typeof note === 'string') line.note = note;
  const effect = map.get('effect');
  if (typeof effect === 'string' && effect) line.effect = effect;
  return line;
}

/**
 * Lecture du projet avec cache : une ligne qui n'a pas changé garde le même objet
 * d'une lecture à l'autre (la grille ne redessine que ce qui a changé).
 */
export class ProjectReader {
  private readonly cache = new Map<Y.Map<unknown>, Omit<SubtitleLine, 'index'>>();
  private readonly indexed = new Map<
    string,
    { base: Omit<SubtitleLine, 'index'>; line: SubtitleLine }
  >();
  private stylesCache: SubtitleStyle[] | null = null;
  private infoCache: ScriptInfo | null = null;
  private metaCache: ProjectMeta | null = null;
  private fontsCache: AssAttachment[] | null = null;

  constructor(
    private readonly doc: Y.Doc,
    private readonly fileId: string,
  ) {
    linesArray(doc).observeDeep((events) => {
      for (const e of events) {
        // Remonte jusqu'à la Y.Map de la ligne touchée.
        let t = e.target as Y.AbstractType<unknown> | null;
        while (t && t.parent !== linesArray(doc)) t = t.parent as Y.AbstractType<unknown> | null;
        if (t instanceof Y.Map) this.cache.delete(t);
      }
    });
    stylesArray(doc).observeDeep(() => (this.stylesCache = null));
    scriptInfoMap(doc).observe(() => (this.infoCache = null));
    metaMap(doc).observe(() => (this.metaCache = null));
    fontsMap(doc).observe(() => (this.fontsCache = null));
  }

  lines(): SubtitleLine[] {
    const raw = linesArray(this.doc)
      .toArray()
      .map((map, order) => {
        let line = this.cache.get(map);
        if (!line) {
          line = readLine(map);
          this.cache.set(map, line);
        }
        return { line, order };
      });
    raw.sort((a, b) => a.line.startMs - b.line.startMs || a.order - b.order);
    return raw.map(({ line }, i) => {
      const prev = this.indexed.get(line.id);
      if (prev && prev.base === line && prev.line.index === i + 1) return prev.line;
      const indexedLine: SubtitleLine = { ...line, index: i + 1 };
      this.indexed.set(line.id, { base: line, line: indexedLine });
      return indexedLine;
    });
  }

  styles(): SubtitleStyle[] {
    this.stylesCache ??= stylesArray(this.doc)
      .toArray()
      .map((m) => m.toJSON() as SubtitleStyle);
    return this.stylesCache;
  }

  scriptInfo(): ScriptInfo {
    this.infoCache ??= {
      title: '',
      playResX: 1920,
      playResY: 1080,
      wrapStyle: 0,
      scaledBorderAndShadow: true,
      rawExtra: {},
      ...(scriptInfoMap(this.doc).toJSON() as Partial<ScriptInfo>),
    };
    return this.infoCache;
  }

  /** Polices jointes au script, triées par nom. */
  fonts(): AssAttachment[] {
    this.fontsCache ??= [...fontsMap(this.doc).entries()]
      .map(([name, data]) => ({ name, data }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return this.fontsCache;
  }

  meta(): ProjectMeta {
    if (!this.metaCache) {
      const m = metaMap(this.doc).toJSON() as Partial<ProjectMeta>;
      this.metaCache = {
        name: m.name ?? '',
        frameRate: m.frameRate ?? { numerator: 24000, denominator: 1001 },
        defaultTimeUnit: m.defaultTimeUnit ?? 'time',
        cpsSettings: m.cpsSettings ?? DEFAULT_CPS_SETTINGS,
        ...(m.videoUrl ? { videoUrl: m.videoUrl } : {}),
        ...(m.videoPath ? { videoPath: m.videoPath } : {}),
        ...(m.assProject ? { assProject: m.assProject } : {}),
        ...(m.assActiveLineId ? { assActiveLineId: m.assActiveLineId } : {}),
      };
    }
    return this.metaCache;
  }

  /** Le projet complet, au format attendu par l'éditeur repris de Moetomo. */
  project(): SubtitleProject {
    const meta = this.meta();
    const fonts = this.fonts();
    return {
      id: this.fileId,
      shareToken: this.fileId,
      name: meta.name,
      frameRate: meta.frameRate,
      defaultTimeUnit: meta.defaultTimeUnit,
      cpsSettings: meta.cpsSettings,
      scriptInfo: this.scriptInfo(),
      styles: this.styles(),
      lines: this.lines(),
      ...(meta.videoUrl ? { videoUrl: meta.videoUrl } : {}),
      ...(fonts.length ? { fonts } : {}),
      createdAt: '',
      updatedAt: '',
    };
  }
}
