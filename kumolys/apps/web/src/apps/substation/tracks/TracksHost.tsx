import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { parentPath } from '@kumolys/shared';
import { createBlankLine, type SubtitleLine, type SubtitleProject } from '@kumolys/subtitle-core';
import { useT } from '../../../i18n';
import { parseFile } from '../fileFormat';
import { askHostOpenFile } from '../hostBridge';
import { useSubstationEnv } from '../SubstationContext';
import { kumolysMediaUrl, parseKumolysMedia } from '../waveform/media';
import { ExtractionToasts } from './ExtractionToasts';
import { PgsDialog, type PgsBatch } from './PgsDialog';
import { canOcrPgs, loadPgsOptions, usePgsStore, type PgsRequest } from './pgsImport';
import { TrackSourcePicker, TracksDialog, type TrackOpener } from './TracksDialog';
import { sourceOf } from './source';
import {
  IMPORT_KEY,
  isPristine,
  isSupName,
  takePendingImport,
  trackLanguage,
  type TrackSource,
} from './tracks';

/** Événement des menus : `{ current: true }` (vidéo ouverte) ou rien (choisir une vidéo). */
export const OPEN_TRACKS_EVENT = 'ms:open-tracks';
/** L'hôte (app pour ordinateur) ouvre une vidéo ou un .sup choisi avec « Ouvrir… ». */
export const OPEN_TRACK_SOURCE_EVENT = 'ms:open-track-source';

interface Props {
  project: SubtitleProject | null;
  author: string;
  localVideoFile: File | null;
  importIntoProject: (patch: {
    scriptInfo?: SubtitleProject['scriptInfo'];
    styles?: SubtitleProject['styles'];
    lines: SubtitleLine[];
  }) => void;
  updateScriptInfo: (scriptInfo: SubtitleProject['scriptInfo']) => void;
  setVideoUrl: (url: string, path?: { space: string; path: string }) => void;
  openLocalVideo: (file: File) => void;
  /** Affiche le panneau « Image d'origine (PGS) ». */
  showPgsPanel: () => void;
}

/**
 * Pistes de sous-titres et PGS dans l'éditeur : menus, fenêtres, reprise d'une piste ouverte
 * depuis une autre fenêtre, avancement des extractions.
 */
export function TracksHost({
  project,
  author,
  localVideoFile,
  importIntoProject,
  updateScriptInfo,
  setVideoUrl,
  openLocalVideo,
  showPgsPanel,
}: Props) {
  const { t, locale } = useT();
  const env = useSubstationEnv();
  const [picking, setPicking] = useState(false);
  const [source, setSource] = useState<TrackSource | null>(null);
  const [pgs, setPgs] = useState<{ req: PgsRequest; label: string; auto: boolean } | null>(null);
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });

  const currentVideo = useCallback((): TrackSource | null => {
    if (localVideoFile) return { kind: 'file', file: localVideoFile, name: localVideoFile.name };
    const k = parseKumolysMedia(projectRef.current?.videoUrl);
    return k ? { kind: 'kumolys', fileId: k.id, name: k.name } : null;
  }, [localVideoFile]);

  const labelOf = useCallback(
    (req: PgsRequest) => {
      if (!req.track) return req.source.name;
      let lang = '';
      const short = trackLanguage(req.track);
      if (short)
        try {
          lang = new Intl.DisplayNames([locale], { type: 'language' }).of(short) ?? short;
        } catch {
          lang = short;
        }
      return [t('Piste n° {n}', { n: req.track.index }), lang, req.track.title ?? '']
        .filter(Boolean)
        .join(' · ')
        .concat(` — ${req.source.name}`);
    },
    [locale, t],
  );

  const loadVideo = useCallback(
    (video: TrackSource | null) => {
      if (!video) return;
      if (video.kind === 'file') openLocalVideo(video.file);
      else
        setVideoUrl(
          kumolysMediaUrl(video.fileId, video.name),
          video.space && video.path ? { space: video.space, path: video.path } : undefined,
        );
    },
    [openLocalVideo, setVideoUrl],
  );

  const openPgs = useCallback(
    (req: PgsRequest) => {
      const auto = canOcrPgs() && loadPgsOptions().autoOcr;
      setPgs({ req, label: labelOf(req), auto });
    },
    [labelOf],
  );

  /** Vidéo ou .sup choisi : fenêtre des pistes, ou fenêtre PGS. */
  const openSource = useCallback(
    (s: TrackSource) => {
      setPicking(false);
      if (isSupName(s.name)) openPgs({ source: s });
      else setSource(s);
    },
    [openPgs],
  );

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ current?: boolean } | undefined>).detail;
      if (detail?.current) {
        const v = currentVideo();
        if (v) setSource(v);
        return;
      }
      setPicking(true);
    };
    const onSource = (e: Event) => {
      const s = (e as CustomEvent<TrackSource | undefined>).detail;
      if (s) openSource(s);
    };
    document.addEventListener(OPEN_TRACKS_EVENT, onOpen);
    document.addEventListener(OPEN_TRACK_SOURCE_EVENT, onSource);
    return () => {
      document.removeEventListener(OPEN_TRACKS_EVENT, onOpen);
      document.removeEventListener(OPEN_TRACK_SOURCE_EVENT, onSource);
    };
  }, [currentVideo, openSource]);

  // Piste ouverte depuis une autre fenêtre : clé « Kumolys Import » de l'en-tête.
  const importId = project?.scriptInfo.rawExtra?.[IMPORT_KEY];
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!project || !importId || handled.current === importId) return;
    handled.current = importId;
    const { [IMPORT_KEY]: _drop, ...rawExtra } = project.scriptInfo.rawExtra ?? {};
    if (env.canWrite) updateScriptInfo({ ...project.scriptInfo, rawExtra });
    const pending = takePendingImport(importId);
    if (!pending) return;
    const video = pending.video ? sourceOf(pending.video) : null;
    if (video) loadVideo(video);
    const tracks = pending.tracks ? sourceOf(pending.tracks) : null;
    // L'import en attente vient du stockage local (système extérieur) : appliqué une seule fois.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (tracks) setSource(tracks);
    const p = pending.pgs;
    const s = p ? sourceOf(p.source) : null;
    if (p && s)
      openPgs({
        source: s,
        language: p.language ?? '',
        ...(p.index !== null
          ? {
              track: {
                index: p.index,
                codec: 'hdmv_pgs_subtitle',
                bitmap: true,
                default: false,
                forced: false,
                ...(p.language ? { language: p.language } : {}),
              },
            }
          : {}),
      });
  }, [project, importId, env.canWrite, updateScriptInfo, loadVideo, openPgs]);

  const folder =
    env.file.space === 'local' || env.file.path === '/'
      ? null
      : { space: env.file.space, dir: parentPath(env.file.path) };

  const opener: TrackOpener = {
    pristine: env.canWrite && isPristine(project?.lines ?? []),
    fillHere: (name, text, video) => {
      const parsed = parseFile(name, text);
      importIntoProject({
        scriptInfo: {
          ...parsed.scriptInfo,
          title: project?.scriptInfo.title || parsed.scriptInfo.title,
        },
        styles: parsed.styles,
        lines: parsed.lines,
      });
      loadVideo(video);
    },
    pgsHere: (req, video) => {
      loadVideo(video);
      openPgs(req);
    },
    folder,
    openKumolys: askHostOpenFile,
  };

  function addLines(batch: PgsBatch) {
    const current = projectRef.current;
    if (!current) return;
    const styleId =
      current.styles.find((s) => s.name === 'Default')?.id ?? current.styles[0]?.id ?? 'Default';
    const created = batch.lines.map((l) => ({
      ...createBlankLine(null, styleId, author),
      startMs: l.startMs,
      endMs: l.endMs,
      text: l.text,
    }));
    // Lignes vides du document de départ remplacées par celles du PGS.
    const kept = current.lines.filter((l) => l.text.trim() || l.isComment);
    importIntoProject({ lines: [...kept, ...created] });
    const store = usePgsStore.getState();
    const session = store.session;
    if (!session) return;
    const lines = { ...session.lines };
    created.forEach((l, i) => {
      lines[l.id] = {
        cue: batch.cues[i] ?? 0,
        text: l.text,
        confidence: batch.confidence[i] ?? null,
      };
    });
    store.setSession({ ...session, lines });
  }

  return (
    <>
      {picking && <TrackSourcePicker onPick={openSource} onClose={() => setPicking(false)} />}
      {source && <TracksDialog source={source} opener={opener} onClose={() => setSource(null)} />}
      {pgs && (
        <PgsDialog
          req={pgs.req}
          label={pgs.label}
          autoStart={pgs.auto}
          onCues={(cues, options) => {
            usePgsStore
              .getState()
              .setSession({ cues, lines: {}, flagUncertain: options.flagUncertain });
            showPgsPanel();
          }}
          onLines={addLines}
          onClose={() => setPgs(null)}
        />
      )}
      <ExtractionToasts onOpen={askHostOpenFile} />
    </>
  );
}
