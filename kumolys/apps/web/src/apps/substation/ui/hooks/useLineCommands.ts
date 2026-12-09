import { useEffect, useRef, useState } from 'react';
import type { SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import { createBlankLine, duplicateLine, mergeLines, renumberLines } from '@kumolys/subtitle-core';
import {
  assToLines,
  blankAtVideoTime,
  joinAsKaraoke,
  linesToAss,
  makeContinuous,
  pasteOver,
  recombine,
  selectedInOrder,
  splitAtFrame,
  swapTwo,
} from '../lib/lineCommands';
import type { PasteOverField } from '../lib/lineCommands';
import { generateId } from '../lib/ids';
import { useT } from '../lib/i18n';
import {
  hasPageTextSelection,
  isTextTarget,
  readClipboard,
  rememberClipboard,
  takeNativeIntent,
  writeClipboard,
} from './lineClipboard';

interface Options {
  project: SubtitleProject | null;
  selectedLineIds: string[];
  setSelectedLineIds: (ids: string[]) => void;
  updateLines: (lines: SubtitleLine[]) => void;
  author: string;
  currentTimeMs: number;
  videoLoaded: boolean;
  showToast: (message: string) => void;
}

/** Lignes à coller par-dessus, en attente du choix des champs. */
export interface PendingPasteOver {
  lines: SubtitleLine[];
  targetCount: number;
  firstIndex: number;
}

/**
 * Commandes de lignes de la grille (clic droit façon Aegisub, Ctrl+C/X/V, Ctrl+Maj+V,
 * Ctrl+D…). Toutes passent par `updateLines`, donc par la co-édition : les autres personnes
 * voient aussitôt les lignes collées, coupées, scindées ou jointes, et Ctrl+Z les annule.
 */
export function useLineCommands(options: Options) {
  const t = useT();
  const ref = useRef({ ...options, t });
  ref.current = { ...options, t };
  const [pendingPasteOver, setPendingPasteOver] = useState<PendingPasteOver | null>(null);

  useEffect(() => {
    const cur = () => ref.current;
    const lastPaste = { at: 0, text: '' };

    function selection(): SubtitleLine[] {
      const { project, selectedLineIds } = cur();
      return project ? selectedInOrder(project.lines, selectedLineIds) : [];
    }
    function selectedAss(): string {
      const { project } = cur();
      const sel = selection();
      return project && sel.length > 0 ? linesToAss(sel, project.styles) : '';
    }
    function deleteSelection() {
      const { project, selectedLineIds, updateLines, setSelectedLineIds } = cur();
      if (!project || selectedLineIds.length === 0) return;
      const set = new Set(selectedLineIds);
      updateLines(renumberLines(project.lines.filter((l) => !set.has(l.id))));
      setSelectedLineIds([]);
    }

    /** Lignes lues dans le presse-papiers : ASS d'abord, sinon une ligne par ligne de texte. */
    function linesFromText(text: string): SubtitleLine[] {
      const { project, author, t } = cur();
      if (!project) return [];
      const ass = assToLines(text, project.styles, author, t('editorPage.history.pasteAss'));
      if (ass.length > 0) return ass;
      const rows = text
        .split(/\r?\n/)
        .map((r) => r.trim())
        .filter(Boolean);
      if (rows.length === 0 || rows.length > 2000) return [];
      const anchor = selection().at(-1) ?? null;
      let startMs = anchor ? anchor.endMs : 0;
      return rows.map((row) => {
        const line: SubtitleLine = {
          id: generateId(),
          index: 0,
          startMs,
          endMs: startMs + 2000,
          styleId: anchor?.styleId ?? project.styles[0]?.id ?? 'Default',
          actor: anchor?.actor ?? '',
          layer: anchor?.layer ?? 0,
          marginL: 0,
          marginR: 0,
          marginV: 0,
          text: row,
          isComment: false,
          history: [
            {
              id: generateId(),
              timestamp: new Date().toISOString(),
              author,
              field: 'other',
              before: null,
              after: null,
              note: t('lineCommands.history.pasteText'),
            },
          ],
        };
        startMs += 2000;
        return line;
      });
    }

    function paste(text: string) {
      const { project, updateLines, setSelectedLineIds, showToast, t } = cur();
      if (!project) return;
      const lines = linesFromText(text);
      if (lines.length === 0) {
        showToast(t('lineCommands.toast.nothingToPaste'));
        return;
      }
      updateLines(renumberLines([...project.lines, ...lines]));
      setSelectedLineIds(lines.map((l) => l.id));
      showToast(t('lineCommands.toast.pasted', { count: lines.length }));
    }

    function openPasteOver(text: string) {
      const { project, showToast, t } = cur();
      if (!project) return;
      const sel = selection();
      if (sel.length === 0) {
        showToast(t('lineCommands.toast.selectFirst'));
        return;
      }
      const lines = linesFromText(text);
      if (lines.length === 0) {
        showToast(t('lineCommands.toast.nothingToPaste'));
        return;
      }
      setPendingPasteOver({ lines, targetCount: sel.length, firstIndex: sel[0].index });
    }

    // ---- évènements natifs (Ctrl+C/X/V, menu Édition)
    let forceCopy = false;
    let menuHandled = false;
    function onCopyOrCut(e: ClipboardEvent) {
      const doc = document;
      if (!forceCopy && (isTextTarget(doc.activeElement) || hasPageTextSelection(doc))) return;
      const text = selectedAss();
      if (!text) return;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', text);
      rememberClipboard(text);
      takeNativeIntent();
      if (forceCopy) menuHandled = true;
      if (e.type === 'cut') {
        const n = selection().length;
        deleteSelection();
        cur().showToast(cur().t('lineCommands.toast.cut', { count: n }));
      }
    }
    function onPaste(e: ClipboardEvent) {
      if (isTextTarget(document.activeElement)) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text.trim() || !cur().project) return;
      e.preventDefault();
      // Le même collage reçu deux fois (raccourci + menu natif) n'est appliqué qu'une fois.
      const now = Date.now();
      if (now - lastPaste.at < 150 && lastPaste.text === text) return;
      lastPaste.at = now;
      lastPaste.text = text;
      if (takeNativeIntent() === 'ms:paste-over-lines') openPasteOver(text);
      else paste(text);
    }

    // ---- entrées du clic droit et raccourcis remappés
    function copyFromMenu(cut: boolean) {
      const text = selectedAss();
      if (!text) return;
      forceCopy = true;
      menuHandled = false;
      try {
        document.execCommand(cut ? 'cut' : 'copy');
      } catch {
        // Navigateur qui refuse : voir writeClipboard ci-dessous.
      } finally {
        forceCopy = false;
      }
      if (menuHandled) return;
      void writeClipboard(text);
      if (cut) {
        const n = selection().length;
        deleteSelection();
        cur().showToast(cur().t('lineCommands.toast.cut', { count: n }));
      }
    }
    const onCopyLines = () => copyFromMenu(false);
    const onCutLines = () => copyFromMenu(true);
    const onPasteLines = () => void readClipboard().then(paste);
    const onPasteOverLines = () => void readClipboard().then(openPasteOver);

    function onInsertLineAt(e: Event) {
      const { project, selectedLineIds, author, updateLines, setSelectedLineIds } = cur();
      const detail = (e as CustomEvent<{ position: 'before' | 'after'; anchorId?: string }>).detail;
      if (!project) return;
      const anchorId = detail?.anchorId ?? selectedLineIds[0];
      const anchor = project.lines.find((l) => l.id === anchorId) ?? null;
      if (!anchor) {
        document.dispatchEvent(new CustomEvent('ms:insert-line'));
        return;
      }
      const blank = createBlankLine(
        anchor,
        project.styles[0]?.id ?? anchor.styleId,
        author,
        detail?.position ?? 'after',
      );
      updateLines(renumberLines([...project.lines, blank]));
      setSelectedLineIds([blank.id]);
    }
    function onInsertVideoTime() {
      const { project, author, updateLines, setSelectedLineIds, currentTimeMs, videoLoaded, t } =
        cur();
      if (!project || !videoLoaded) return;
      const blank = blankAtVideoTime(
        selection()[0] ?? null,
        project.styles[0]?.id ?? 'Default',
        currentTimeMs,
        project.frameRate,
        author,
        t('lineCommands.history.insertVideoTime'),
      );
      updateLines(renumberLines([...project.lines, blank]));
      setSelectedLineIds([blank.id]);
    }
    function onDuplicate() {
      const { project, author, updateLines, setSelectedLineIds } = cur();
      const set = new Set(selection().map((l) => l.id));
      if (!project || set.size === 0) return;
      const result: SubtitleLine[] = [];
      const newIds: string[] = [];
      for (const line of project.lines) {
        result.push(line);
        if (set.has(line.id)) {
          const dup = duplicateLine(line, author);
          result.push(dup);
          newIds.push(dup.id);
        }
      }
      updateLines(renumberLines(result));
      setSelectedLineIds(newIds);
    }
    function onSplit(e: Event) {
      const { project, selectedLineIds, author, updateLines, setSelectedLineIds } = cur();
      const { currentTimeMs, videoLoaded, t, showToast } = cur();
      if (!project || selectedLineIds.length === 0) return;
      if (!videoLoaded) {
        showToast(t('lineCommands.toast.needVideo'));
        return;
      }
      const side = (e as CustomEvent<{ side: 'before' | 'after' }>).detail?.side ?? 'after';
      const res = splitAtFrame(
        project.lines,
        selectedLineIds,
        currentTimeMs,
        project.frameRate,
        side,
        author,
        t('lineCommands.history.split'),
      );
      updateLines(res.lines);
      setSelectedLineIds(res.newIds);
    }
    function onSwap() {
      const { project, selectedLineIds, author, updateLines, t } = cur();
      if (!project || selectedLineIds.length !== 2) return;
      updateLines(swapTwo(project.lines, selectedLineIds, author, t('lineCommands.history.swap')));
    }
    function onJoin(e: Event) {
      const { project, author, updateLines, setSelectedLineIds, t } = cur();
      const mode = (e as CustomEvent<{ mode: 'keepFirst' | 'concatenateAll' | 'karaoke' }>).detail
        ?.mode;
      const sel = selection();
      if (!project || sel.length < 2 || !mode) return;
      const merged =
        mode === 'karaoke'
          ? joinAsKaraoke(sel, author, t('lineCommands.history.joinKaraoke'))
          : mergeLines(sel, mode, author);
      if (!merged) return;
      const set = new Set(sel.map((l) => l.id));
      updateLines(renumberLines([...project.lines.filter((l) => !set.has(l.id)), merged]));
      setSelectedLineIds([merged.id]);
    }
    function onContinuous(e: Event) {
      const { project, selectedLineIds, author, updateLines, t } = cur();
      const which = (e as CustomEvent<{ which: 'start' | 'end' }>).detail?.which ?? 'start';
      if (!project || selectedLineIds.length === 0) return;
      updateLines(
        makeContinuous(
          project.lines,
          selectedLineIds,
          which,
          author,
          t('lineCommands.history.continuous'),
        ),
      );
    }
    function onRecombine() {
      const { project, selectedLineIds, author, updateLines, setSelectedLineIds, t } = cur();
      if (!project || selectedLineIds.length < 2) return;
      const res = recombine(
        project.lines,
        selectedLineIds,
        author,
        t('lineCommands.history.recombine'),
      );
      updateLines(res.lines);
      setSelectedLineIds(res.keptIds);
    }

    const listeners: [string, (e: Event) => void][] = [
      ['ms:copy-lines', onCopyLines],
      ['ms:cut-lines', onCutLines],
      ['ms:paste-lines', onPasteLines],
      ['ms:paste-over-lines', onPasteOverLines],
      ['ms:insert-line-at', onInsertLineAt],
      ['ms:insert-line-video-time', onInsertVideoTime],
      ['ms:duplicate-lines', onDuplicate],
      ['ms:split-lines', onSplit],
      ['ms:swap-lines', onSwap],
      ['ms:join-lines', onJoin],
      ['ms:continuous-times', onContinuous],
      ['ms:recombine-lines', onRecombine],
    ];
    for (const [name, fn] of listeners) document.addEventListener(name, fn);
    document.addEventListener('copy', onCopyOrCut);
    document.addEventListener('cut', onCopyOrCut);
    document.addEventListener('paste', onPaste);
    return () => {
      for (const [name, fn] of listeners) document.removeEventListener(name, fn);
      document.removeEventListener('copy', onCopyOrCut);
      document.removeEventListener('cut', onCopyOrCut);
      document.removeEventListener('paste', onPaste);
    };
  }, []);

  function confirmPasteOver(fields: ReadonlySet<PasteOverField>) {
    const { project, selectedLineIds, author, updateLines, setSelectedLineIds, t } = ref.current;
    const pending = pendingPasteOver;
    setPendingPasteOver(null);
    if (!project || !pending || fields.size === 0) return;
    const res = pasteOver(
      project.lines,
      selectedLineIds,
      pending.lines,
      fields,
      author,
      t('lineCommands.history.pasteOver'),
    );
    if (res.changedIds.length === 0) return;
    updateLines(res.lines);
    setSelectedLineIds(res.changedIds);
  }

  return {
    pendingPasteOver,
    confirmPasteOver,
    cancelPasteOver: () => setPendingPasteOver(null),
  };
}
