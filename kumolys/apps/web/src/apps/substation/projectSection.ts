import type * as Y from 'yjs';
import { msToFrame, renumberLines, type SubtitleProject } from '@kumolys/subtitle-core';
import {
  mergeAssProjectInfo,
  readAssProjectInfo,
  type AssProjectInfo,
  type AssProjectSection,
} from '@kumolys/subtitle-formats';
import type { ProjectMeta } from './projectDoc';
import { useUiStore } from './ui/state/uiStore';

/**
 * Section projet des .ass à l'enregistrement : emplacement de la vidéo, ligne courante,
 * défilement et position de la vidéo (voir packages/subtitle-formats/src/assProject.ts).
 *
 * L'éditeur ouvert sur un document déclare ici son état (`registerProjectState`) ; celui qui
 * enregistre (fenêtre du cloud, app de bureau) demande la section à écrire avec
 * `projectSectionForSave`. En co-édition, chacun écrit SA ligne et SA position : ce sont
 * celles de la personne qui enregistre.
 */

/** État propre à la personne qui édite, au moment d'enregistrer. */
export interface LiveProjectState {
  activeLineId: string | null;
  /** Première ligne visible de la grille (rang à partir de 0), si connue. */
  scrollRow: number | null;
  /** Position de la vidéo en millisecondes, si une vidéo est chargée. */
  videoMs: number | null;
  /**
   * Vidéo et audio relatifs au .ass : chaîne = chemin connu, null = aucune vidéo,
   * undefined = vidéo chargée mais chemin inconnu (on garde alors celui du fichier).
   */
  videoFile: string | null | undefined;
  audioFile?: string | null;
}

type StateReader = () => Promise<LiveProjectState>;

const states = new WeakMap<Y.Doc, StateReader>();
/** Section écrite en dernier par cette fenêtre (« Enregistrer sans » la garde ensuite). */
const lastWritten = new WeakMap<Y.Doc, AssProjectSection | undefined>();
/** Réponse donnée dans cette session (« Demander » : l'enregistrement auto la reprend). */
const sessionChoice = new WeakMap<Y.Doc, boolean>();

export function registerProjectState(doc: Y.Doc, read: StateReader): () => void {
  states.set(doc, read);
  return () => {
    if (states.get(doc) === read) states.delete(doc);
  };
}

export function isAssFile(name: string): boolean {
  return /\.(ass|ssa)$/i.test(name);
}

/** Ce que montre la boîte « Enregistrer l'emplacement de la vidéo et la ligne courante ». */
export interface ProjectSaveDetails {
  videoFile: string | null;
  /** Numéro affiché dans la grille (à partir de 1). */
  lineNumber: number | null;
  videoFrame: number | null;
  videoMs: number | null;
}

export type ProjectSaveAnswer = { include: boolean; remember: boolean } | null;

type Asker = (details: ProjectSaveDetails) => Promise<ProjectSaveAnswer>;
const askers = new WeakMap<Y.Doc, Asker>();

/** La boîte de dialogue de l'éditeur (ProjectSaveDialog) se déclare ici. */
export function registerProjectSaveAsker(doc: Y.Doc, ask: Asker): () => void {
  askers.set(doc, ask);
  return () => {
    if (askers.get(doc) === ask) askers.delete(doc);
  };
}

function compute(
  project: SubtitleProject,
  meta: ProjectMeta,
  state: LiveProjectState,
  original: AssProjectSection | undefined,
): { info: AssProjectInfo; details: ProjectSaveDetails } {
  const before = readAssProjectInfo(original);
  const ordered = renumberLines(project.lines);
  const row = state.activeLineId ? ordered.findIndex((l) => l.id === state.activeLineId) : -1;
  const frame =
    state.videoMs !== null ? msToFrame(Math.max(0, state.videoMs), meta.frameRate) : null;
  const videoFile =
    state.videoFile === undefined ? before.videoFile : (state.videoFile ?? undefined);
  const audioFile =
    state.audioFile === undefined
      ? state.videoFile === undefined
        ? before.audioFile
        : undefined
      : (state.audioFile ?? undefined);
  const info: AssProjectInfo = {
    ...(videoFile ? { videoFile } : {}),
    ...(audioFile ? { audioFile } : {}),
    ...(row >= 0 ? { activeLine: row } : {}),
    ...(state.scrollRow !== null && state.scrollRow >= 0
      ? { scrollPosition: state.scrollRow }
      : row >= 0
        ? { scrollPosition: Math.max(0, row - 3) }
        : {}),
    ...(frame !== null && videoFile ? { videoPosition: frame } : {}),
  };
  return {
    info,
    details: {
      videoFile: videoFile ?? null,
      lineNumber: row >= 0 ? row + 1 : null,
      videoFrame: info.videoPosition ?? null,
      videoMs: info.videoPosition !== undefined ? state.videoMs : null,
    },
  };
}

/**
 * Section à écrire dans le .ass, ou `null` si la personne annule l'enregistrement.
 * `manual` : Ctrl+S ou Fichier › Enregistrer (la seule occasion où la question est posée).
 */
export async function projectSectionForSave(
  doc: Y.Doc,
  project: SubtitleProject,
  meta: ProjectMeta,
  manual: boolean,
): Promise<AssProjectSection | undefined | null> {
  const original = lastWritten.has(doc) ? lastWritten.get(doc) : meta.assProject;
  const read = states.get(doc);
  if (!read) return original;
  const pref = useUiStore.getState().projectSaveSection;
  let include: boolean;
  if (pref === 'always') include = true;
  else if (pref === 'never') include = false;
  else if (!manual) include = sessionChoice.get(doc) ?? false;
  else {
    const ask = askers.get(doc);
    const { details } = compute(project, meta, await read(), original);
    const answer = ask ? await ask(details) : { include: true, remember: false };
    if (!answer) return null;
    include = answer.include;
    sessionChoice.set(doc, include);
    if (answer.remember) useUiStore.getState().setProjectSaveSection(include ? 'always' : 'never');
  }
  if (!include) return original;
  const { info } = compute(project, meta, await read(), original);
  const section = mergeAssProjectInfo(original, info);
  lastWritten.set(doc, section);
  return section;
}
