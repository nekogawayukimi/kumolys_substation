import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { GrammarService, isGrammarLanguage } from '../../kumolys/apps/server/src/grammar/service';
import {
  DEFAULT_GRAMMAR_PREFS,
  GRAMMAR_IPC,
  parseGrammarInput,
  type GrammarCheckOutput,
  type GrammarPrefs,
  type GrammarStatus,
} from '../shared/grammar';

/**
 * Correcteur dans l'app : le même service que le serveur de Kumolys (LanguageTool dans un petit
 * serveur Java sur 127.0.0.1, jeton tiré au hasard), lancé à la première vérification et
 * arrêté après 10 minutes sans demande. Le dossier grammar/ (lib/ + jre/ de cette machine) est
 * livré dans les ressources de l'app (scripts/build-grammar.sh, electron-builder.yml).
 */
export async function setupGrammar(opts: {
  /** Genre de la fenêtre qui demande ; undefined si elle n'est pas à nous. */
  windowKind: (e: IpcMainInvokeEvent) => 'instance' | 'local' | undefined;
  changed: () => void;
}): Promise<{ stop: () => void }> {
  const prefsFile = path.join(app.getPath('userData'), 'grammar.json');
  let prefs: GrammarPrefs = { ...DEFAULT_GRAMMAR_PREFS };
  try {
    const saved = JSON.parse(await readFile(prefsFile, 'utf8')) as Partial<GrammarPrefs>;
    if (typeof saved.alwaysLocal === 'boolean') prefs.alwaysLocal = saved.alwaysLocal;
  } catch {
    /* première fois */
  }
  const dir = app.isPackaged
    ? path.join(process.resourcesPath, 'grammar')
    : path.join(app.getAppPath(), 'vendor', 'grammar');
  const service = new GrammarService({
    dir,
    // 512 Mo suffisent aux quatre langues ; l'app partage l'ordinateur avec la vidéo.
    maxHeap: '768m',
    log: {
      debug: () => undefined,
      warn: (message, fields) => console.warn(message, fields ?? ''),
    },
  });
  const none: GrammarCheckOutput = { engine: 'none', results: [] };

  const kindOf = (e: IpcMainInvokeEvent) => {
    const kind = opts.windowKind(e);
    if (!kind) throw new Error('Fenêtre inconnue.');
    return kind;
  };

  ipcMain.handle(GRAMMAR_IPC.check, async (e, raw): Promise<GrammarCheckOutput> => {
    const kind = kindOf(e);
    const input = parseGrammarInput(raw);
    if (!input) throw new Error('Paramètres invalides.');
    // Fichier d'une instance et « Toujours utiliser le moteur de cet ordinateur » décoché :
    // l'éditeur passe par l'instance.
    if (kind === 'instance' && !prefs.alwaysLocal) return none;
    if (!isGrammarLanguage(input.language) || !(await service.available())) return none;
    try {
      return { engine: 'languagetool', results: await service.check(input) };
    } catch (err) {
      console.warn('Correcteur :', err instanceof Error ? err.message : err);
      return none;
    }
  });
  ipcMain.handle(GRAMMAR_IPC.status, async (e): Promise<GrammarStatus> => {
    kindOf(e);
    return { available: await service.available(), running: service.running(), prefs };
  });
  ipcMain.handle(GRAMMAR_IPC.setPrefs, async (e, patch: unknown): Promise<GrammarPrefs> => {
    kindOf(e);
    const p = (patch ?? {}) as Partial<GrammarPrefs>;
    if (typeof p.alwaysLocal === 'boolean') prefs = { ...prefs, alwaysLocal: p.alwaysLocal };
    await writeFile(prefsFile, JSON.stringify(prefs));
    opts.changed();
    return prefs;
  });
  return { stop: () => service.stop() };
}
