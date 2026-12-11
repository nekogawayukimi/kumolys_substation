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
}

/** Fichiers qu'une piste donne (un .sup et/ou un .ass pour un PGS). */
export function outputsOf(
  plan: Pick<ExtractionPlan, 'source' | 'text' | 'pgs'>,
  track: MediaSubtitleTrack,
): { name: string; format: SubtitleTrackFormat | 'ocr' }[] {
  if (isPgsTrack(track)) {
    const pgs = canOcrPgs() ? plan.pgs : 'sup';
    const out: { name: string; format: SubtitleTrackFormat | 'ocr' }[] = [];
    if (pgs !== 'ocr')
      out.push({ name: trackFileName(plan.source.name, track, 'sup'), format: 'sup' });
    if (pgs !== 'sup')
      out.push({ name: trackFileName(plan.source.name, track, 'ass'), format: 'ocr' });
    return out;
  }
  const format: SubtitleTrackFormat = plan.text;
  const ext = subtitleTrackExtension(track, format);
  return [{ name: trackFileName(plan.source.name, track, ext), format }];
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
