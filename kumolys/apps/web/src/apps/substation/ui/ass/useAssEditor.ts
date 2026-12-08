import { useCallback, useMemo } from 'react';
import type {
  HistoryEntry,
  SubtitleLine,
  SubtitleProject,
  SubtitleStyle,
} from '@kumolys/subtitle-core';
import type { LineHistoryChange } from '../hooks/useRealtimeProject';
import { useUiStore } from '../state/uiStore';
import { generateId } from '../lib/ids';
import { editLeading, parseLeading } from './overrideTags';
import { assPlayRes } from './playRes';
import type { LeadingBlock } from './overrideTags';

export type AssScope = 'line' | 'selection' | 'style';
export type BlockEdit = (block: LeadingBlock, line: SubtitleLine) => LeadingBlock;

export interface AssEditor {
  line: SubtitleLine | null;
  style: SubtitleStyle | null;
  /** Texte affiché (aperçu en cours compris). */
  text: string;
  block: LeadingBlock;
  playResX: number;
  playResY: number;
  selectionCount: number;
  canWrite: boolean;
  /** Aperçu immédiat sur la vidéo (ligne active seulement), sans rien enregistrer. */
  preview: (edit: BlockEdit) => void;
  /** Enregistre la modification sur la ligne active, ou sur la sélection selon la portée. */
  commit: (edit: BlockEdit, scope?: AssScope) => void;
  /** Modifie le style de la ligne active (portée « Style »). */
  commitStyle: (patch: Partial<SubtitleStyle>) => void;
}

interface Options {
  project: SubtitleProject | null;
  selectedLineIds: string[];
  livePreviewText: { lineId: string; text: string } | null;
  previewLineText: (lineId: string, text: string) => void;
  clearLivePreviewText: () => void;
  updateLine: (lineId: string, changes: Partial<SubtitleLine>, history?: LineHistoryChange) => void;
  updateLines: (lines: SubtitleLine[]) => void;
  updateStyles: (styles: SubtitleStyle[]) => void;
  author: string;
  canWrite: boolean;
  note: string;
}

/** État partagé du panneau ASS et des outils sur la vidéo (Kumolys 1.1). */
export function useAssEditor(o: Options): AssEditor {
  const {
    project,
    selectedLineIds,
    livePreviewText,
    previewLineText,
    clearLivePreviewText,
    updateLine,
    updateLines,
    updateStyles,
    author,
    canWrite,
    note,
  } = o;
  const scopeFromStore = useUiStore((s) => s.assScope);
  const primaryId = selectedLineIds[0] ?? null;
  const line = useMemo(
    () => project?.lines.find((l) => l.id === primaryId) ?? null,
    [project, primaryId],
  );
  const style = useMemo(
    () => (line ? (project?.styles.find((s) => s.id === line.styleId) ?? null) : null),
    [project, line],
  );
  const text = line ? (livePreviewText?.lineId === line.id ? livePreviewText.text : line.text) : '';
  const block = useMemo(() => parseLeading(text), [text]);

  const preview = useCallback(
    (edit: BlockEdit) => {
      if (!line || !canWrite) return;
      previewLineText(
        line.id,
        editLeading(text, (b) => edit(b, line)),
      );
    },
    [line, text, canWrite, previewLineText],
  );

  const commit = useCallback(
    (edit: BlockEdit, scope?: AssScope) => {
      if (!line || !project || !canWrite) return;
      const effective = scope ?? scopeFromStore;
      if (effective === 'selection' && selectedLineIds.length > 1) {
        const targets = new Set(selectedLineIds);
        const next = project.lines.map((l) => {
          if (!targets.has(l.id)) return l;
          const after = editLeading(l.text, (b) => edit(b, l));
          if (after === l.text) return l;
          const entry: HistoryEntry = {
            id: generateId(),
            timestamp: new Date().toISOString(),
            author,
            field: 'text',
            before: l.text,
            after,
            note,
          };
          return { ...l, text: after, history: [...l.history, entry] };
        });
        updateLines(next);
      } else {
        const after = editLeading(line.text, (b) => edit(b, line));
        if (after !== line.text) {
          updateLine(line.id, { text: after }, { field: 'text', before: line.text, after, note });
        }
      }
      clearLivePreviewText();
    },
    [
      line,
      project,
      canWrite,
      scopeFromStore,
      selectedLineIds,
      author,
      note,
      updateLines,
      updateLine,
      clearLivePreviewText,
    ],
  );

  const commitStyle = useCallback(
    (patch: Partial<SubtitleStyle>) => {
      if (!project || !style || !canWrite) return;
      updateStyles(project.styles.map((s) => (s.id === style.id ? { ...s, ...patch } : s)));
    },
    [project, style, canWrite, updateStyles],
  );

  return {
    line,
    style,
    text,
    block,
    playResX: assPlayRes(project).x,
    playResY: assPlayRes(project).y,
    selectionCount: selectedLineIds.length,
    canWrite,
    preview,
    commit,
    commitStyle,
  };
}
