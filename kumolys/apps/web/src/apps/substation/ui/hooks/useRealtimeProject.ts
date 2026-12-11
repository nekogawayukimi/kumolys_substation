import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as Y from 'yjs';
import { presenceAvatarUrl } from '@kumolys/shared';
import type {
  AssAttachment,
  HistoryEntry,
  HistoryField,
  SubtitleLine,
  SubtitleProject,
  SubtitleStyle,
} from '@kumolys/subtitle-core';
import { generateId } from '../lib/ids';
import { useAuthorName } from './useAuthorName';
import { useSubstationEnv } from '../../SubstationContext';
import {
  LOCAL,
  applyFonts,
  applyLines,
  applyMeta,
  applyScriptInfo,
  applyStyles,
  fontsMap,
  linesArray,
  metaMap,
  scriptInfoMap,
  stylesArray,
  updateLineInDoc,
} from '../../projectDoc';
import { isAllowedVideoUrl } from '../../videoUrl';

export interface LineHistoryChange {
  field: HistoryField;
  before: unknown;
  after: unknown;
  note?: string;
}

interface AwarenessState {
  user?: { id?: number; name?: string; avatarVersion?: string | null };
  editing?: string | null;
}

/**
 * Projet ouvert dans Substation, version Kumolys : même interface que le hook temps réel
 * de Moetomo (Socket.io + verrou par ligne), mais branché sur le document Yjs du fichier.
 * Il n'y a plus de verrou : tout le monde modifie en même temps, les modifications sont
 * fusionnées par Yjs, et chacun voit qui édite quelle ligne (présence).
 */

const pendingUndoDestroy = new WeakMap<Y.UndoManager, number>();
export function useRealtimeProject(_shareToken: string) {
  const env = useSubstationEnv();
  const { session, reader, canWrite, user } = env;
  const doc = session.doc;
  const awareness = session.awareness;
  const { name: author } = useAuthorName();
  const authorRef = useRef(author);
  authorRef.current = author;

  // ---- projet (relu à chaque modification du document, lignes inchangées réutilisées)
  const version = useRef(0);
  const subscribeDoc = useCallback(
    (notify: () => void) => {
      let frame: number | null = null;
      const onUpdate = () => {
        version.current++;
        // Plusieurs modifications dans la même image : une seule relecture.
        if (frame === null)
          frame = requestAnimationFrame(() => {
            frame = null;
            notify();
          });
      };
      doc.on('update', onUpdate);
      return () => {
        doc.off('update', onUpdate);
        if (frame !== null) cancelAnimationFrame(frame);
      };
    },
    [doc],
  );
  const snapshot = useRef<{ version: number; project: SubtitleProject | null }>({
    version: -1,
    project: null,
  });
  const getProject = useCallback((): SubtitleProject | null => {
    if (snapshot.current.version !== version.current) {
      const empty =
        linesArray(doc).length === 0 && stylesArray(doc).length === 0 && metaMap(doc).size === 0;
      snapshot.current = { version: version.current, project: empty ? null : reader.project() };
    }
    return snapshot.current.project;
  }, [doc, reader]);
  const project = useSyncExternalStore(subscribeDoc, getProject);
  const projectRef = useRef<SubtitleProject | null>(project);
  projectRef.current = project;

  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);

  // ---- annuler / rétablir : seulement ses propres modifications (Y.UndoManager)
  const undoManager = useMemo(
    () =>
      new Y.UndoManager(
        [linesArray(doc), stylesArray(doc), scriptInfoMap(doc), metaMap(doc), fontsMap(doc)],
        {
          trackedOrigins: new Set([LOCAL]),
          captureTimeout: 400,
        },
      ),
    [doc],
  );
  // Destruction différée : en mode strict (développement), React démonte puis remonte l'effet
  // tout de suite avec le même gestionnaire, qu'il ne faut pas détruire (Ctrl+Z ne marchait plus).
  useEffect(() => {
    const pending = pendingUndoDestroy.get(undoManager);
    if (pending !== undefined) window.clearTimeout(pending);
    return () => {
      pendingUndoDestroy.set(
        undoManager,
        window.setTimeout(() => undoManager.destroy(), 0),
      );
    };
  }, [undoManager]);

  /** Coupe le groupe d'annulation en cours : la prochaine modification s'annulera à part. */
  const pushUndoSnapshot = useCallback(() => undoManager.stopCapturing(), [undoManager]);
  const undo = useCallback(() => {
    undoManager.undo();
  }, [undoManager]);
  const redo = useCallback(() => {
    undoManager.redo();
  }, [undoManager]);

  // ---- brouillon de calage (G/Maj+G, C/V, pavé numérique), repris tel quel de Moetomo
  const [pendingTiming, setPendingTimingState] = useState<{
    lineId: string;
    startMs: number;
    endMs: number;
    baseStartMs: number;
    baseEndMs: number;
  } | null>(null);
  useEffect(() => {
    setPendingTimingState((prev) => (prev && prev.lineId === selectedLineIds[0] ? prev : null));
  }, [selectedLineIds]);
  useEffect(() => {
    setPendingTimingState((prev) => {
      if (!prev) return prev;
      const line = project?.lines.find((l) => l.id === prev.lineId);
      if (!line || line.startMs !== prev.baseStartMs || line.endMs !== prev.baseEndMs) return null;
      return prev;
    });
  }, [project]);
  const setPendingTiming = useCallback(
    (lineId: string, changes: { startMs?: number; endMs?: number }) => {
      setPendingTimingState((prev) => {
        const base =
          prev && prev.lineId === lineId
            ? prev
            : (() => {
                const line = projectRef.current?.lines.find((l) => l.id === lineId);
                return line
                  ? {
                      lineId,
                      startMs: line.startMs,
                      endMs: line.endMs,
                      baseStartMs: line.startMs,
                      baseEndMs: line.endMs,
                    }
                  : null;
              })();
        return base ? { ...base, ...changes } : prev;
      });
    },
    [],
  );
  const discardPendingTiming = useCallback(() => setPendingTimingState(null), []);

  // ---- présence : qui a le fichier ouvert, qui édite quelle ligne (sans verrou)
  const subscribeAwareness = useCallback(
    (notify: () => void) => {
      awareness.on('change', notify);
      return () => awareness.off('change', notify);
    },
    [awareness],
  );
  const awarenessKey = useRef<{ key: string; states: [number, AwarenessState][] }>({
    key: '',
    states: [],
  });
  const getAwareness = useCallback(() => {
    const states = [...awareness.getStates().entries()] as [number, AwarenessState][];
    const key = JSON.stringify(
      states.map(([id, s]) => [id, s.user?.name, s.user?.avatarVersion, s.editing]),
    );
    if (key !== awarenessKey.current.key) awarenessKey.current = { key, states };
    return awarenessKey.current.states;
  }, [awareness]);
  const presence = useSyncExternalStore(subscribeAwareness, getAwareness);
  const collaborators = useMemo(
    () =>
      presence.map(([clientId, s]) => ({
        socketId: String(clientId),
        author: clientId === doc.clientID ? authorRef.current : (s.user?.name ?? '…'),
        avatar: s.user?.id ? presenceAvatarUrl(s.user.id, s.user.avatarVersion) : null,
      })),
    [presence, doc],
  );
  const editingByLine = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [clientId, s] of presence) {
      if (!s.editing) continue;
      out[s.editing] = clientId === doc.clientID ? authorRef.current : (s.user?.name ?? '…');
    }
    return out;
  }, [presence, doc]);
  /** Lignes que les autres sont en train de modifier (affichées, jamais bloquées). */
  const editingByOthers = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [clientId, s] of presence) {
      if (!s.editing || clientId === doc.clientID) continue;
      out[s.editing] = s.user?.name ?? '…';
    }
    return out;
  }, [presence, doc]);
  // Plus de verrou : aucune ligne n'est jamais refusée.
  const lockedByOthers = useMemo<Record<string, string>>(() => ({}), []);
  useEffect(() => {
    if (awareness.getLocalState() === null || !awareness.getLocalState()?.user)
      awareness.setLocalStateField('user', {
        id: user.id,
        name: user.displayName,
        avatarVersion: user.avatarVersion ?? null,
      });
  }, [awareness, user.id, user.displayName, user.avatarVersion]);
  const setEditingLine = useCallback(
    (lineId: string | null) => {
      awareness.setLocalStateField('editing', lineId);
    },
    [awareness],
  );

  // ---- écritures (dans le document : diffusées et gardées par la co-édition)
  const guard = useCallback(() => canWrite, [canWrite]);

  const updateLine = useCallback(
    (lineId: string, changes: Partial<SubtitleLine>, historyChange?: LineHistoryChange) => {
      if (!guard()) return;
      const current = projectRef.current?.lines.find((l) => l.id === lineId);
      let fullChanges: Partial<SubtitleLine> = changes;
      if (historyChange && current) {
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author: authorRef.current,
          field: historyChange.field,
          before: historyChange.before,
          after: historyChange.after,
          note: historyChange.note,
        };
        fullChanges = { ...changes, history: [...current.history, entry] };
      }
      updateLineInDoc(doc, lineId, fullChanges);
    },
    [doc, guard],
  );

  const commitPendingTiming = useCallback(() => {
    setPendingTimingState((prev) => {
      if (!prev) return prev;
      const line = projectRef.current?.lines.find((l) => l.id === prev.lineId);
      if (line && (prev.startMs !== line.startMs || prev.endMs !== line.endMs)) {
        updateLine(
          prev.lineId,
          { startMs: prev.startMs, endMs: prev.endMs },
          {
            field: 'timing',
            before: { startMs: line.startMs, endMs: line.endMs },
            after: { startMs: prev.startMs, endMs: prev.endMs },
          },
        );
      }
      return null;
    });
  }, [updateLine]);

  const updateLines = useCallback(
    (lines: SubtitleLine[], base?: SubtitleLine[]) => {
      if (!guard()) return;
      pushUndoSnapshot();
      // Fusion à trois : `lines` a été calculé à partir du projet affiché (ou de `base`, l'état
      // de départ d'un traitement long comme un script, pour garder les modifications des autres).
      applyLines(doc, lines, base ?? projectRef.current?.lines);
    },
    [doc, guard, pushUndoSnapshot],
  );

  const updateStyles = useCallback(
    (styles: SubtitleStyle[]) => {
      if (!guard()) return;
      applyStyles(doc, styles);
    },
    [doc, guard],
  );

  const updateScriptInfo = useCallback(
    (scriptInfo: SubtitleProject['scriptInfo']) => {
      if (!guard()) return;
      applyScriptInfo(doc, scriptInfo);
    },
    [doc, guard],
  );

  /** Polices jointes au script (section [Fonts]) : ajout ou remplacement, retrait par nom. */
  const updateFonts = useCallback(
    (add: AssAttachment[], remove: string[] = []) => {
      if (!guard()) return;
      applyFonts(doc, add, remove);
    },
    [doc, guard],
  );

  const importIntoProject = useCallback(
    (patch: {
      scriptInfo?: SubtitleProject['scriptInfo'];
      styles?: SubtitleStyle[];
      lines: SubtitleLine[];
    }) => {
      if (!guard()) return;
      pushUndoSnapshot();
      doc.transact(() => {
        if (patch.scriptInfo) applyScriptInfo(doc, patch.scriptInfo);
        if (patch.styles) applyStyles(doc, patch.styles);
        applyLines(doc, patch.lines, projectRef.current?.lines);
      }, LOCAL);
    },
    [doc, guard, pushUndoSnapshot],
  );

  /** Média du projet : seulement une vidéo ou un audio choisi dans Kumolys. */
  const setVideoUrl = useCallback(
    (videoUrl: string, videoPath?: { space: string; path: string }) => {
      if (!guard()) return;
      const trimmed = videoUrl.trim();
      if (trimmed !== '' && !isAllowedVideoUrl(trimmed)) return;
      // Espace et chemin de la vidéo choisie dans Kumolys : écrits relatifs au .ass (section
      // projet du fichier). Retirés avec la vidéo ou pour un lien sans chemin connu.
      applyMeta(doc, {
        videoUrl: trimmed === '' ? undefined : trimmed,
        videoPath: trimmed === '' ? undefined : videoPath,
      });
    },
    [doc, guard],
  );

  const renameProject = useCallback(
    (name: string) => {
      if (!guard()) return;
      applyMeta(doc, { name });
    },
    [doc, guard],
  );

  /** Purge de l'historique de toutes les lignes (administrateurs). */
  const clearAllHistory = useCallback((): boolean => {
    if (!guard() || !user.isAdmin || !projectRef.current) return false;
    pushUndoSnapshot();
    doc.transact(() => {
      for (const line of projectRef.current?.lines ?? [])
        if (line.history.length > 0) updateLineInDoc(doc, line.id, { history: [] });
    }, LOCAL);
    return true;
  }, [doc, guard, user.isAdmin, pushUndoSnapshot]);

  const [livePreviewText, setLivePreviewTextState] = useState<{
    lineId: string;
    text: string;
  } | null>(null);
  const previewLineText = useCallback((lineId: string, text: string) => {
    setLivePreviewTextState({ lineId, text });
  }, []);
  const clearLivePreviewText = useCallback(() => {
    setLivePreviewTextState(null);
  }, []);

  return {
    project,
    accessDenied: false,
    selectedLineIds,
    setSelectedLineIds,
    updateStyles,
    clearAllHistory,
    updateLine,
    updateLines,
    undo,
    redo,
    pushUndoSnapshot,
    setVideoUrl,
    importIntoProject,
    updateScriptInfo,
    updateFonts,
    renameProject,
    setEditingLine,
    lockedByOthers,
    editingByLine,
    editingByOthers,
    collaborators,
    author,
    livePreviewText,
    previewLineText,
    clearLivePreviewText,
    pendingTiming,
    setPendingTiming,
    discardPendingTiming,
    commitPendingTiming,
    // La traduction IA passait par le Socket.io de Moetomo : rebranchée plus tard.
    socket: null,
  };
}
