import { create } from 'zustand';
import {
  subtitleTrackExtension,
  type MediaSubtitleTrack,
  type SubtitleTrackFormat,
} from '@kumolys/shared';
import { parsePgs } from '@kumolys/subtitle-formats';
import { substationHost } from '../hostServices';
import {
  downloadZip,
  writeOutput,
  type Conflict,
  type Destination,
  type OutputFile,
} from './destination';
import { canOcrPgs, loadPgsOptions, ocrLanguageFor, pgsOcrLines } from './pgsImport';
import { extractTrack } from './source';
import { assFile, baseOf, isPgsTrack, trackFileName, type TrackSource } from './tracks';

/** Pistes texte : format d'origine, ou toutes en ASS / en SRT. */
export type TextChoice = 'original' | 'ass' | 'srt';
/** Pistes PGS : .sup d'origine, texte par OCR (.ass), ou les deux. */
export type PgsChoice = 'sup' | 'ocr' | 'both';

export interface ExtractionPlan {
  source: TrackSource;
  tracks: MediaSubtitleTrack[];
  text: TextChoice;
  pgs: PgsChoice;
  conflict: Conflict;
  destination: Destination;
  /** Noms choisis avant l'extraction (sans extension), par numéro de piste. */
  names?: Record<number, string>;
}

/** Nom proposé d'une piste, sans extension (« Phare_E05.2.fr.Complets »). */
export function proposedBase(videoName: string, track: MediaSubtitleTrack): string {
  return baseOf(trackFileName(videoName, track, 'x'));
}

/** Retire une extension tapée à la main (« Phare.ass » → « Phare ») et les espaces autour. */
export function cleanBase(base: string, exts: string[]): string {
  let b = base.trim();
  for (const ext of exts)
    if (b.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) {
      b = b.slice(0, -ext.length - 1).trimEnd();
      break;
    }
  return b;
}

export type NameProblem = 'empty' | 'char' | 'duplicate';

// eslint-disable-next-line no-control-regex -- caractères de contrôle interdits dans un nom
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]/;

/** Problème d'un nom (sans extension) ; les doublons sont vus par `namesProblems`. */
export function nameProblem(base: string): NameProblem | null {
  if (!base || base === '.' || base === '..') return 'empty';
  if (FORBIDDEN.test(base)) return 'char';
  return null;
}

/** Problème de chaque piste du plan : nom vide, caractère interdit, même nom qu'un autre fichier. */
export function namesProblems(
  plan: Pick<ExtractionPlan, 'source' | 'text' | 'pgs' | 'names'>,
  tracks: MediaSubtitleTrack[],
): Record<number, NameProblem> {
  const out: Record<number, NameProblem> = {};
  const seen = new Map<string, number>();
  for (const tr of tracks) {
    const files = outputsOf(plan, tr);
    const p = nameProblem(baseOf(files[0]?.name ?? ''));
    if (p) {
      out[tr.index] = p;
      continue;
    }
    for (const f of files) {
      const key = f.name.toLowerCase();
      const other = seen.get(key);
      if (other !== undefined && other !== tr.index) {
        out[tr.index] = 'duplicate';
        out[other] ??= 'duplicate';
      } else seen.set(key, tr.index);
    }
  }
  return out;
}

/** Fichiers qu'une piste donne (un .sup et/ou un .ass pour un PGS). */
export function outputsOf(
  plan: Pick<ExtractionPlan, 'source' | 'text' | 'pgs' | 'names'>,
  track: MediaSubtitleTrack,
): { name: string; ext: string; format: SubtitleTrackFormat | 'ocr' }[] {
  const files: { ext: string; format: SubtitleTrackFormat | 'ocr' }[] = [];
  if (isPgsTrack(track)) {
    const pgs = canOcrPgs() ? plan.pgs : 'sup';
    if (pgs !== 'ocr') files.push({ ext: 'sup', format: 'sup' });
    if (pgs !== 'sup') files.push({ ext: 'ass', format: 'ocr' });
  } else {
    const format: SubtitleTrackFormat = plan.text;
    files.push({ ext: subtitleTrackExtension(track, format), format });
  }
  const typed = plan.names?.[track.index];
  const base =
    typed === undefined
      ? proposedBase(plan.source.name, track)
      : cleanBase(
          typed,
          files.map((f) => f.ext),
        );
  return files.map((f) => ({ ...f, name: `${base}.${f.ext}` }));
}

export interface ExtractionJob {
  id: number;
  videoName: string;
  destination: Destination;
  /** Fichiers prévus, dans l'ordre. */
  planned: string[];
  /** Fichiers écrits (noms réels). */
  done: string[];
  /** Fichier en cours et son avancement (0 à 1, OCR seulement). */
  current: { name: string; progress: number | null } | null;
  /** Première piste texte écrite dans Kumolys (« Ouvrir dans Substation »). */
  openable: { space: string; path: string; name: string } | null;
  error: string | null;
  finished: boolean;
  abort: AbortController;
}

interface ExtractionStore {
  jobs: ExtractionJob[];
  update: (id: number, patch: Partial<ExtractionJob>) => void;
  add: (job: ExtractionJob) => void;
  dismiss: (id: number) => void;
}

export const useExtractionStore = create<ExtractionStore>((set) => ({
  jobs: [],
  update: (id, patch) =>
    set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) })),
  add: (job) => set((s) => ({ jobs: [...s.jobs, job] })),
  dismiss: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),
}));

let nextJob = 1;

/** Lance l'extraction ; elle continue même si la fenêtre des pistes se ferme. */
export function startExtraction(plan: ExtractionPlan): number {
  const id = nextJob++;
  const abort = new AbortController();
  const planned = plan.tracks.flatMap((t) => outputsOf(plan, t).map((o) => o.name));
  const store = useExtractionStore.getState();
  store.add({
    id,
    videoName: plan.source.name,
    destination: plan.destination,
    planned,
    done: [],
    current: null,
    openable: null,
    error: null,
    finished: false,
    abort,
  });
  void run(id, plan, abort.signal);
  return id;
}

async function run(id: number, plan: ExtractionPlan, signal: AbortSignal): Promise<void> {
  const { update } = useExtractionStore.getState();
  const done: string[] = [];
  let openable: ExtractionJob['openable'] = null;
  const planned = plan.tracks.reduce((n, t) => n + outputsOf(plan, t).length, 0);
  const bundle: OutputFile[] = [];
  try {
    for (const track of plan.tracks) {
      const outputs = outputsOf(plan, track);
      // Une piste PGS n'est lue qu'une fois, même pour .sup + texte.
      let sup: Uint8Array | null = null;
      for (const out of outputs) {
        if (signal.aborted) throw new DOMException('Arrêté', 'AbortError');
        update(id, { current: { name: out.name, progress: null } });
        let data: Uint8Array;
        if (out.format === 'ocr') {
          sup ??= (await extractTrack(plan.source, track, 'original', signal)).data;
          const cues = parsePgs(sup);
          const options = loadPgsOptions();
          const ocr = substationHost().ocr;
          const info = ocr ? await ocr.info() : null;
          const lang = ocrLanguageFor(track.language ?? '', info?.languages ?? {}, options.lang);
          const result = await pgsOcrLines(
            cues,
            { ...options, lang },
            info?.acceleration ?? 'auto',
            (i) => update(id, { current: { name: out.name, progress: (i + 1) / cues.length } }),
            signal,
          );
          data = new TextEncoder().encode(assFile(baseOf(out.name), result.lines));
        } else {
          const extracted = await extractTrack(plan.source, track, out.format, signal);
          data = extracted.data;
          if (isPgsTrack(track)) sup = data;
        }
        // Téléchargements : une archive s'il y a plusieurs fichiers.
        const zipped = plan.destination.kind === 'download' && planned > 1;
        if (zipped) bundle.push({ name: out.name, data });
        const written = zipped
          ? out.name
          : await writeOutput(plan.destination, { name: out.name, data }, plan.conflict);
        done.push(written);
        if (!openable && plan.destination.kind === 'kumolys' && !written.endsWith('.sup'))
          openable = {
            space: plan.destination.space,
            path: `${plan.destination.dir.replace(/\/+$/, '')}/${written}`,
            name: written,
          };
        update(id, { done: [...done], openable });
      }
    }
    if (bundle.length) downloadZip(`${baseOf(plan.source.name)}-sous-titres.zip`, bundle);
    update(id, { current: null, finished: true });
  } catch (err) {
    update(id, {
      current: null,
      finished: true,
      error:
        err instanceof DOMException && err.name === 'AbortError'
          ? 'aborted'
          : err instanceof Error
            ? err.message
            : String(err),
    });
  }
}
