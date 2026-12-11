// Lance une commande d'un script Lua (Boîte à outils › Scripts) sur le projet ouvert et applique
// le résultat en UNE étape d'annulation, quel que soit le nombre de points d'annulation demandés.
// Le script travaille sur une copie : s'il échoue, est annulé ou arrêté, rien n'est modifié.

import { useEffect, useRef, useState } from 'react';
import type { SubtitleLine, SubtitleProject, SubtitleStyle } from '@kumolys/subtitle-core';
import type { DialogRequest, DialogResponse } from '../../lua/engine';
import { docToProject, projectToDoc } from '../../lua/doc';
import { scriptFrameFromMs } from '../../lua/frames';
import { substationHost } from '../../hostServices';
import { scriptLibrary } from '../../lua/library';
import { BUNDLED_SCRIPTS } from '../../lua/pack/bundled';
import type { MeasureFont, RunEnv } from '../../lua/protocol';
import { runScript, type RunningScript } from '../../lua/runner';
import { AutomationDialog } from '../components/Scripts/AutomationDialog';
import { ScriptsManagerModal } from '../components/Scripts/ScriptsManagerModal';
import { ScriptRunModal, type ScriptRunView } from '../components/Scripts/ScriptRunModal';
import { getCurrentKeyframesMs } from '../lib/currentKeyframes';
import { resolveEmbeddedFont } from '../lib/embeddedFonts';
import { t } from '../lib/i18n';
import { getLanguage } from '../lib/language';
import { SUBLIME } from '../../edition';
import { generateId } from '../lib/ids';
import {
  useScriptsStore,
  type ScriptCommandRef,
  type ScriptJournalEntry,
} from '../state/scriptsStore';
import { useUiStore } from '../state/uiStore';

export interface ScriptRunnerOptions {
  project: SubtitleProject | null;
  selectedLineIds: string[];
  setSelectedLineIds(ids: string[]): void;
  canWrite: boolean;
  author: string;
  fileName: string;
  updateLines(lines: SubtitleLine[], base?: SubtitleLine[]): void;
  updateStyles(styles: SubtitleStyle[]): void;
  updateScriptInfo(info: SubtitleProject['scriptInfo']): void;
  pushUndoSnapshot(): void;
  videoSize(): { width: number; height: number } | null;
  currentTimeMs?: number;
}

/** Le script n'affiche sa fenêtre qu'au-delà de ce délai (pas de clignotement pour les rapides). */
const SHOW_DELAY_MS = 400;

function measureFonts(styles: SubtitleStyle[]): MeasureFont[] {
  const seen = new Set<string>();
  const out: MeasureFont[] = [];
  for (const s of styles) {
    const key = `${s.fontName.toLowerCase()}|${s.bold ? 1 : 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const found = resolveEmbeddedFont(s.fontName, s.bold);
    out.push({
      fontName: s.fontName,
      bold: s.bold,
      url: found ? new URL(found.url, window.location.href).href : null,
      distinctBold: found?.isDistinctBold ?? false,
    });
  }
  return out;
}

const BUNDLED_FLAG = 'kumolys.sublime.bundledScripts';

/**
 * Kumolys SubLime : installe les scripts livrés (pack « Outils de base ») au premier lancement,
 * puis les tient à jour avec l'application. Un script livré retiré par la personne ne revient pas.
 */
async function installBundledScripts(): Promise<void> {
  const store = useScriptsStore.getState();
  const lib = store.library;
  if (lib.kind !== 'device' || !store.loaded) return;
  let seen: number[];
  try {
    seen = JSON.parse(localStorage.getItem(BUNDLED_FLAG) ?? '[]') as number[];
  } catch {
    seen = [];
  }
  let changed = false;
  for (const b of BUNDLED_SCRIPTS) {
    const installed = store.scripts.find((s) => s.catalogId === b.id);
    const firstTime = !seen.includes(b.id);
    if ((firstTime && !installed) || installed?.updateAvailable) {
      try {
        await lib.installFromCatalog(b.id);
        changed = true;
      } catch (err) {
        console.warn('[Scripts] installation du script livré impossible', b.fileName, err);
        continue;
      }
    }
    if (firstTime) seen.push(b.id);
  }
  localStorage.setItem(BUNDLED_FLAG, JSON.stringify(seen));
  if (changed) await useScriptsStore.getState().refresh();
}

export function useScriptRunner(opts: ScriptRunnerOptions) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [view, setView] = useState<ScriptRunView | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [dialog, setDialog] = useState<{
    id: number;
    title: string;
    request: DialogRequest;
    resolve: (r: DialogResponse) => void;
  } | null>(null);
  const runningRef = useRef<RunningScript | null>(null);
  const busyRef = useRef(false);
  const dialogSeq = useRef(0);

  const run = async (ref: ScriptCommandRef) => {
    const o = optsRef.current;
    const { showToast } = useUiStore.getState();
    const store = useScriptsStore.getState();
    if (!o.project || busyRef.current) return;
    if (!o.canWrite) {
      showToast(t('scripts.run.readOnly'));
      return;
    }
    const script = store.scripts.find((s) => s.id === ref.scriptId);
    if (!script) return;
    busyRef.current = true;
    store.setLastRun(ref);
    const shortName = ref.name.split('/').pop()?.trim() || ref.name;
    const title = t('scripts.run.title', { name: shortName });
    const log: string[] = [];
    let current: ScriptRunView = { title, phase: 'loading', log };
    const update = (patch: Partial<ScriptRunView>) => {
      current = { ...current, ...patch };
      setView(current);
    };
    setView(current);
    setVisible(false);
    const showTimer = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    const journal = (outcome: ScriptJournalEntry['outcome'], detail?: string) =>
      store.addJournal({
        at: new Date().toISOString(),
        script: script.meta.name || script.fileName,
        command: ref.name,
        outcome,
        detail,
        log: [...log],
      });
    // Message bref du script (aegisub.kumolys.notify) : remplace le message habituel de fin.
    let notice: string | null = null;
    const finish = (phase: 'done' | 'error', message?: string) => {
      if (phase === 'done' && notice) message = notice;
      window.clearTimeout(showTimer);
      runningRef.current = null;
      busyRef.current = false;
      // Fenêtre gardée ouverte seulement s'il y a quelque chose à lire.
      if (log.length > 0 || phase === 'error') {
        update({ phase, message });
        setVisible(true);
      } else {
        setView(null);
        setVisible(false);
        if (message) showToast(message);
      }
    };

    try {
      const lib = useScriptsStore.getState().library;
      const [source, files] = await Promise.all([
        lib.source(script.id),
        lib.siblings(script.id).catch(() => ({})),
      ]);
      // Copie figée du projet : base de la fusion, pour ne pas écraser les autres co-éditeurs.
      const base = optsRef.current.project;
      if (!base) {
        finish('done');
        return;
      }
      const { doc, lineIndex } = projectToDoc(base);
      const selection = optsRef.current.selectedLineIds
        .map((id) => lineIndex.get(id))
        .filter((n): n is number => n !== undefined)
        .sort((a, b) => a - b);
      const activeId = optsRef.current.selectedLineIds[0];
      const active = (activeId && lineIndex.get(activeId)) || selection[0] || 0;
      const activeLine = activeId ? base.lines.find((l) => l.id === activeId) : undefined;
      const fr = base.frameRate;
      const env: RunEnv = {
        fileName: o.fileName,
        frameRate: fr ? { numerator: fr.numerator, denominator: fr.denominator } : null,
        video: o.videoSize(),
        keyframes: fr ? getCurrentKeyframesMs().map((ms) => scriptFrameFromMs(ms, fr)) : [],
        audioSelection: activeLine ? { start: activeLine.startMs, end: activeLine.endMs } : null,
        projectProperties: {
          video_file: base.videoUrl ?? '',
          active_line: active,
          video_position:
            fr && o.currentTimeMs !== undefined ? scriptFrameFromMs(o.currentTimeMs, fr) : 0,
        },
        fonts: measureFonts(base.styles),
        files,
        language: getLanguage(),
        edition: SUBLIME ? 'sublime' : 'substation',
      };
      update({ phase: 'running' });
      const running = runScript(
        {
          source,
          fileName: script.fileName,
          macro: ref.macro,
          doc,
          selection,
          active,
          env,
          timeoutMs: useScriptsStore.getState().timeoutSec * 1000,
        },
        {
          onLog: (level, text) => {
            // Niveaux 0 à 3 affichés, comme le réglage par défaut du format d'origine.
            if (level > 3) return;
            log.push(text);
            update({ log: [...log] });
          },
          onNotice: (text) => {
            notice = text;
          },
          onProgress: (p) => {
            update({
              ...(p.percent !== undefined ? { percent: p.percent } : {}),
              ...(p.task !== undefined ? { task: p.task } : {}),
              ...(p.title ? { title: p.title } : {}),
            });
          },
          onDialog: (request) =>
            new Promise<DialogResponse>((resolve) => {
              dialogSeq.current += 1;
              setDialog({
                id: dialogSeq.current,
                title: current.title,
                request,
                resolve: (r) => {
                  setDialog(null);
                  resolve(r);
                },
              });
            }),
        },
      );
      runningRef.current = running;
      const outcome = await running.done;
      setDialog(null);

      switch (outcome.kind) {
        case 'done': {
          const now = optsRef.current;
          const result = docToProject(base, outcome.doc, {
            generateId,
            author: now.author,
            note: t('scripts.run.history', { name: shortName }),
          });
          const changed =
            outcome.modified &&
            (result.changedLines > 0 || result.stylesChanged || result.infoChanged);
          if (changed) {
            // Une seule étape d'annulation : lignes, styles et en-tête ensemble.
            if (result.changedLines > 0) now.updateLines(result.lines, base.lines);
            else now.pushUndoSnapshot();
            if (result.stylesChanged) now.updateStyles(result.styles);
            if (result.infoChanged) now.updateScriptInfo(result.scriptInfo);
            now.pushUndoSnapshot();
          }
          if (outcome.selection) {
            const ids = outcome.selection
              .map((n) => result.lineIdAt.get(n))
              .filter((id): id is string => typeof id === 'string');
            if (ids.length > 0) now.setSelectedLineIds(ids);
          }
          journal(changed ? 'applied' : 'unchanged');
          finish(
            'done',
            changed
              ? t('scripts.run.applied', { name: shortName, count: result.changedLines })
              : t('scripts.run.noChange', { name: shortName }),
          );
          break;
        }
        case 'cancelled':
          journal('cancelled');
          finish('done', t('scripts.run.cancelled'));
          break;
        case 'stopped':
          journal('stopped');
          finish('done', t('scripts.run.stopped'));
          break;
        case 'timeout':
          journal('timeout');
          finish('error', t('scripts.run.timeout', { sec: useScriptsStore.getState().timeoutSec }));
          break;
        case 'not-applicable':
          journal('skipped');
          finish('done', t('scripts.run.notApplicable'));
          break;
        case 'error':
          journal('error', outcome.message);
          finish('error', outcome.message);
          break;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      journal('error', message);
      finish('error', message);
    }
  };
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    // Scripts de l'ordinateur si l'hôte (bureau, SubLime) en fournit, sinon ceux du compte.
    const store = useScriptsStore.getState();
    store.setLibrary(scriptLibrary(substationHost().scripts));
    void store.refresh().then(() => (SUBLIME ? installBundledScripts() : undefined));
    const onRun = (e: Event) => {
      const detail = (e as CustomEvent<ScriptCommandRef>).detail;
      if (detail) void runRef.current(detail);
    };
    const onRepeat = () => {
      const last = useScriptsStore.getState().lastRun;
      if (last) void runRef.current(last);
    };
    const onManage = () => setManagerOpen(true);
    document.addEventListener('ms:run-script', onRun);
    document.addEventListener('ms:repeat-last-script', onRepeat);
    document.addEventListener('ms:open-scripts-manager', onManage);
    return () => {
      document.removeEventListener('ms:run-script', onRun);
      document.removeEventListener('ms:repeat-last-script', onRepeat);
      document.removeEventListener('ms:open-scripts-manager', onManage);
      runningRef.current?.stop();
    };
  }, []);

  const scriptsHost = substationHost().scripts;
  const element = (
    <>
      {view && (visible || dialog) && !dialog && (
        <ScriptRunModal
          view={view}
          onStop={() => runningRef.current?.stop()}
          onClose={() => {
            setView(null);
            setVisible(false);
          }}
        />
      )}
      {dialog && (
        <AutomationDialog
          key={dialog.id}
          title={dialog.title}
          request={dialog.request}
          onAnswer={dialog.resolve}
        />
      )}
      {managerOpen && scriptsHost && (
        <ScriptsManagerModal host={scriptsHost} onClose={() => setManagerOpen(false)} />
      )}
    </>
  );
  return { element };
}
