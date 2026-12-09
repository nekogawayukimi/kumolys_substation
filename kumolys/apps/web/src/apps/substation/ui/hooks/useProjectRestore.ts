import { useCallback, useEffect, useRef, useState } from 'react';
import { frameToMs, renumberLines, type SubtitleProject } from '@kumolys/subtitle-core';
import { readAssProjectInfo, relativeMediaPath, resolveMediaPath } from '@kumolys/subtitle-formats';
import { substationHost } from '../../hostServices';
import { isAssFile, registerProjectState } from '../../projectSection';
import type { SubstationEnv } from '../../SubstationContext';
import { gridTopLine, scrollGridTo } from '../lib/gridScroll';
import { useUiStore } from '../state/uiStore';

/** Message « Projet repris » ou « Vidéo introuvable » après l'ouverture. */
export interface ProjectNotice {
  kind: 'restored' | 'missing';
  videoFile: string | null;
  lineNumber: number | null;
  videoFrame: number | null;
  videoMs: number | null;
}

/** Vidéo de la section projet qui n'existe pas à côté du fichier. */
export interface MissingProjectVideo {
  path: string;
  searchedIn: string | null;
}

interface Options {
  env: SubstationEnv;
  project: SubtitleProject | null;
  selectedLineIds: string[];
  setSelectedLineIds: (ids: string[]) => void;
  /** Une vidéo (ou un audio) est chargée dans le lecteur. */
  mediaLoaded: boolean;
  playerReady: () => boolean;
  seekTo: (ms: number) => void;
  currentTimeMs: number;
  /** Média de l'appareil chargé (app pour ordinateur : relatif au sous-titre). */
  localMediaFile: File | null;
  openLocalMedia: (file: File) => void;
}

/**
 * Section projet des .ass (« [Aegisub Project Garbage] ») à l'ouverture : vidéo ouverte seule,
 * ligne active, défilement de la grille et position de la vidéo ; puis déclaration de l'état
 * courant pour l'écrire à l'enregistrement (voir projectSection.ts).
 */
export function useProjectRestore({
  env,
  project,
  selectedLineIds,
  setSelectedLineIds,
  mediaLoaded,
  playerReady,
  seekTo,
  currentTimeMs,
  localMediaFile,
  openLocalMedia,
}: Options) {
  const [notice, setNotice] = useState<ProjectNotice | null>(null);
  const [missing, setMissing] = useState<MissingProjectVideo | null>(null);
  const doneRef = useRef(false);
  /** Position à rejoindre dès que la vidéo est prête (ms). */
  const pendingPositionRef = useRef<number | null>(null);
  const isLocal = env.file.space === 'local';
  const ass = isAssFile(env.file.name);

  useEffect(() => {
    if (doneRef.current || !project || !ass) return;
    doneRef.current = true;
    const meta = env.reader.meta();
    const info = readAssProjectInfo(meta.assProject);
    if (!meta.assProject?.length) return;
    const prefs = useUiStore.getState();
    const ordered = renumberLines(project.lines);
    let lineNumber: number | null = null;
    if (prefs.projectRestoreLine && meta.assActiveLineId) {
      const row = ordered.findIndex((l) => l.id === meta.assActiveLineId);
      if (row >= 0) {
        lineNumber = row + 1;
        setSelectedLineIds([meta.assActiveLineId]);
        const top = info.scrollPosition !== undefined ? ordered[info.scrollPosition] : undefined;
        // Après le rendu de la sélection (qui fait déjà apparaître la ligne).
        if (top) requestAnimationFrame(() => requestAnimationFrame(() => scrollGridTo(top.id)));
      }
    }
    const rel = info.videoFile ?? info.audioFile;
    const position =
      prefs.projectRestorePosition && info.videoPosition !== undefined
        ? frameToMs(info.videoPosition, project.frameRate)
        : null;
    const restored = (videoFile: string | null) =>
      setNotice({
        kind: 'restored',
        videoFile,
        lineNumber,
        videoFrame: videoFile && position !== null ? (info.videoPosition ?? null) : null,
        videoMs: videoFile ? position : null,
      });
    const lost = (path: string, searchedIn: string | null) => {
      setMissing({ path, searchedIn });
      setNotice({ kind: 'missing', videoFile: path, lineNumber, videoFrame: null, videoMs: null });
    };
    if (!rel || !prefs.projectOpenVideo) {
      if (lineNumber !== null) restored(null);
      return;
    }
    if (isLocal) {
      const host = substationHost().project;
      if (!host) {
        if (lineNumber !== null) restored(null);
        return;
      }
      void host.openBeside(env.fileId, rel).then(
        ({ file, searchedIn }) => {
          if (!file) return lost(rel, searchedIn);
          pendingPositionRef.current = position;
          openLocalMedia(file);
          restored(rel);
        },
        () => lost(rel, null),
      );
      return;
    }
    // Cloud (et fichiers d'une instance dans l'app) : la vidéo a été cherchée à l'ouverture du
    // fichier (SubstationPage, withProjectVideo) et mise dans le projet pour tout le monde.
    const abs = env.file.path === '/' ? null : resolveMediaPath(env.file.path, rel);
    if (abs && meta.videoPath?.path === abs && project.videoUrl) {
      pendingPositionRef.current = position;
      restored(rel);
    } else if (project.videoUrl) {
      // Introuvable, mais le fichier a aussi un lien de vidéo Kumolys : on le garde.
      pendingPositionRef.current = position;
      restored(null);
    } else {
      lost(rel, abs ? abs.slice(0, abs.lastIndexOf('/')) || '/' : null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  // Position de la vidéo, une fois le lecteur prêt (après le placement au début de la ligne
  // active, qui se fait à la sélection).
  useEffect(() => {
    if (!mediaLoaded || pendingPositionRef.current === null) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => {
      const ms = pendingPositionRef.current;
      if (ms === null) return;
      if (playerReady()) {
        pendingPositionRef.current = null;
        seekTo(ms);
      } else if (++tries < 40) timer = setTimeout(attempt, 250);
    };
    timer = setTimeout(attempt, 400);
    return () => clearTimeout(timer);
  }, [mediaLoaded, playerReady, seekTo]);

  // Un média choisi ensuite : plus de message « introuvable ».
  useEffect(() => {
    if (mediaLoaded) setMissing(null);
  }, [mediaLoaded]);

  // État courant, lu à l'enregistrement.
  const live = useRef({ selectedLineIds, currentTimeMs, mediaLoaded, localMediaFile, project });
  live.current = { selectedLineIds, currentTimeMs, mediaLoaded, localMediaFile, project };
  useEffect(() => {
    if (!ass) return;
    return registerProjectState(env.session.doc, async () => {
      const cur = live.current;
      const meta = env.reader.meta();
      let videoFile: string | null | undefined;
      if (isLocal) {
        const host = substationHost().project;
        videoFile =
          cur.localMediaFile && host
            ? ((await host.relativePath(env.fileId, cur.localMediaFile).catch(() => null)) ??
              undefined)
            : undefined;
      } else if (
        cur.project?.videoUrl &&
        meta.videoPath &&
        meta.videoPath.space === env.file.space &&
        env.file.path !== '/'
      ) {
        videoFile = relativeMediaPath(env.file.path, meta.videoPath.path);
      }
      const top = gridTopLine();
      const ordered = cur.project ? renumberLines(cur.project.lines) : [];
      const scrollRow = top ? ordered.findIndex((l) => l.id === top) : -1;
      return {
        activeLineId: cur.selectedLineIds[0] ?? null,
        scrollRow: scrollRow >= 0 ? scrollRow : null,
        videoMs: cur.mediaLoaded ? cur.currentTimeMs : null,
        videoFile,
      };
    });
  }, [ass, env, isLocal]);

  const dismissNotice = useCallback(() => setNotice(null), []);
  const dismissMissing = useCallback(() => setMissing(null), []);
  return { notice, dismissNotice, missing, dismissMissing };
}
