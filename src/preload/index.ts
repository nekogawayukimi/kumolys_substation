import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  HOST_FILE_TYPE,
  IPC,
  type DesktopBridge,
  type InstanceSummary,
  type LicenceInfo,
  type MenuCommand,
  type OpenedFile,
  type UpdateState,
} from '../shared/ipc';
import {
  TOOLS_IPC as T,
  type OnAbort,
  type ToolsBridge,
  type WhisperSourceInput,
} from '../shared/tools';
import { FONTS_IPC as F, type FontsBridge } from '../shared/fonts';
import { SCRIPTS_IPC as S, type ScriptsBridge } from '../shared/scripts';
import { GRAMMAR_IPC } from '../shared/grammar';

function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const fn = (_e: unknown, value: T) => listener(value);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

/** Message d'erreur sans le préfixe ajouté par Electron (« Error invoking remote method… »). */
function clean(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  return new Error(message.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ''));
}

async function call<R>(channel: string, ...args: unknown[]): Promise<R> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as R;
  } catch (err) {
    throw clean(err);
  }
}

let jobs = 0;

/** Tâche longue : avancement reçu au fil de l'eau, arrêt par le signal. */
async function job<R>(
  channel: string,
  onProgress: ((v: never) => void) | null,
  onAbort: OnAbort | null,
  ...args: unknown[]
): Promise<R> {
  const id = `${Date.now().toString(36)}-${++jobs}`;
  const listener = (_e: unknown, jobId: string, value: unknown) => {
    if (jobId === id) onProgress?.(value as never);
  };
  ipcRenderer.on(T.progress, listener);
  let finished = false;
  onAbort?.(() => {
    if (!finished) ipcRenderer.send(T.cancel, id);
  });
  try {
    return await call<R>(channel, id, ...args);
  } finally {
    finished = true;
    ipcRenderer.removeListener(T.progress, listener);
  }
}

/**
 * Chemin d'un fichier choisi par la personne (sélecteur, glisser-déposer). Un `File` fabriqué
 * par la page n'a pas de chemin : il est refusé.
 */
function pathOf(file: File): string {
  const p = webUtils.getPathForFile(file);
  if (p) return p;
  // Média trouvé à côté du sous-titre (section projet des .ass) : le processus principal le
  // retrouve par son identifiant.
  if (file.type.startsWith(HOST_FILE_TYPE))
    return `kumolys-host:${file.type.slice(HOST_FILE_TYPE.length)}`;
  throw new Error('Ce fichier n’est pas sur l’ordinateur.');
}

/** Vidéo ou son à lire : chemin d'un fichier choisi, ou numéro d'un fichier d'instance. */
function sourceOf(source: WhisperSourceInput) {
  return source.kind === 'file'
    ? { kind: 'file', path: pathOf(source.file) }
    : { kind: 'kumolys', fileId: source.fileId };
}

const tools: ToolsBridge = {
  mediaStatus: () => call(T.mediaStatus),
  mediaPrepare: (file, caps, onProgress, onAbort) =>
    job(T.mediaPrepare, onProgress, onAbort, pathOf(file), caps),
  mediaPeaks: async (file, onProgress, onAbort) => {
    const data = await job<Uint8Array>(T.mediaPeaks, onProgress, onAbort, pathOf(file));
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  },
  setMediaPrefs: (prefs) => call(T.mediaPrefs, prefs),
  clearCache: () => call(T.clearCache),
  openCacheFolder: () => ipcRenderer.send(T.openCache),
  whisperStatus: () => call(T.whisperStatus),
  whisperTranscribe: (input, onEvent, onAbort) =>
    job(T.whisperTranscribe, onEvent, onAbort, { ...input, source: sourceOf(input.source) }),
  whisperDownload: (id, onProgress, onAbort) => job(T.whisperDownload, onProgress, onAbort, id),
  whisperRemove: (id) => call(T.whisperRemove, id),
  whisperAddModel: () => call(T.whisperAdd),
  setWhisperAcceleration: (id) => call(T.whisperAccel, id),
  // ONNX Runtime n'existe qu'en 64 bits (x64, arm64) : pas d'OCR sur Linux 32 bits.
  ocrSupported: process.arch === 'x64' || process.arch === 'arm64',
  ocrStatus: () => call(T.ocrStatus),
  ocrProbe: (source) => call(T.ocrProbe, sourceOf(source)),
  ocrFrame: (source, timeMs) => call(T.ocrFrame, sourceOf(source), timeMs),
  ocrRun: (input, onProgress, onAbort) =>
    job(T.ocrRun, onProgress, onAbort, { ...input, source: sourceOf(input.source) }),
  ocrDownload: (id, onProgress, onAbort) => job(T.ocrDownload, onProgress, onAbort, id),
  ocrRemove: (id) => call(T.ocrRemove, id),
  setOcrAcceleration: (id) => call(T.ocrAccel, id),
  ocrSaveBeside: (video, extension, text) => call(T.ocrSave, pathOf(video), extension, text),
  ocrChooseFolder: () => call(T.ocrFolder),
  ocrKeepAwake: () => call(T.ocrAwake),
  ocrRelease: (id) => ipcRenderer.send(T.ocrRelease, id),
  ocrSleep: () => ipcRenderer.send(T.ocrSleep),
  ocrImages: (input, onProgress, onAbort) => job(T.ocrImages, onProgress, onAbort, input),
  tracksList: (file) => call(T.tracksList, pathOf(file)),
  tracksExtract: (file, index, format) => call(T.tracksExtract, pathOf(file), index, format),
  tracksShare: (file) => call(T.tracksShare, pathOf(file)),
  tracksChooseFolder: (near) => {
    let p: string | undefined;
    try {
      p = near ? pathOf(near) : undefined;
    } catch {
      p = undefined;
    }
    return call(T.tracksFolder, p);
  },
  tracksFolderOf: (file) => {
    try {
      return call(T.tracksFolderOf, pathOf(file));
    } catch {
      return Promise.resolve(null);
    }
  },
  tracksWrite: (folder, name, data, conflict) => call(T.tracksWrite, folder, name, data, conflict),
  tracksShowFolder: (folder) => void call(T.tracksShow, folder).catch(() => undefined),
  aiStatus: () => call(T.aiStatus),
  setAiPrefs: (prefs) => call(T.aiPrefs, prefs),
  setAiKey: (key) => call(T.aiKey, key),
  clearAiKey: () => call(T.aiClear),
  testAiKey: () => call(T.aiTest),
  aiTranslate: async (input, onAbort) => {
    const res = await job<{ text: string } | { code: string; message: string }>(
      T.aiTranslate,
      null,
      onAbort,
      input,
    );
    if ('text' in res) return res.text;
    throw Object.assign(new Error(res.message), { code: res.code });
  },
  openPreferences: (section) => ipcRenderer.send(T.preferences, section),
  onToolsChange: (listener) => {
    const fn = () => listener();
    ipcRenderer.on(T.changed, fn);
    return () => ipcRenderer.removeListener(T.changed, fn);
  },
};

/** Pont exposé à l'interface (`window.kumolysDesktop`) : liste fermée, sans accès à Node. */
const fonts: FontsBridge = {
  fontsList: () => call(F.list),
  fontsRead: (key) => call(F.read, key),
  fontsStatus: () => call(F.status),
  fontsSetPrefs: (patch) => call(F.setPrefs, patch),
  fontsClearCache: () => call(F.clearCache),
  fontsRefresh: () => call(F.refresh),
  fontsSaveFolder: (files) => call(F.saveFolder, files),
  fontsSaveZip: (name, data) => call(F.saveZip, name, data),
};

/** Scripts Lua du dossier des scripts (Préférences › Scripts). */
const scripts: ScriptsBridge = {
  scriptsList: () => call(S.list),
  scriptsSource: (id) => call(S.source, id),
  scriptsSiblings: (id) => call(S.siblings, id),
  scriptsSaveMeta: (id, meta) => call(S.saveMeta, id, meta),
  scriptsAdd: (fileName, source, meta) => call(S.add, fileName, source, meta),
  scriptsSetEnabled: (id, enabled) => call(S.setEnabled, id, enabled),
  scriptsRemove: (id) => call(S.remove, id),
  scriptsChooseFolder: () => call(S.chooseFolder),
  scriptsOpenFolder: () => call(S.openFolder),
  scriptsSetTimeout: (sec) => call(S.setTimeout, sec),
};

const bridge: DesktopBridge = {
  ...tools,
  ...fonts,
  ...scripts,
  info: () => ipcRenderer.invoke(IPC.info),
  projectOpenBeside: (token, relative) => call(IPC.projectBeside, token, relative),
  projectRelativePath: (token, file) => call(IPC.projectRelative, token, pathOf(file)),
  openFile: (newWindow) => ipcRenderer.invoke(IPC.open, newWindow),
  newWindow: (templateId) => ipcRenderer.send(IPC.newWindow, templateId),
  openDocument: (name, text) => ipcRenderer.send(IPC.openDocument, name, text),
  takePendingFile: () => ipcRenderer.invoke(IPC.pending),
  saveFile: (token, text) => ipcRenderer.invoke(IPC.save, token, text),
  saveFileAs: (name, text) => ipcRenderer.invoke(IPC.saveAs, name, text),
  setDocumentState: (title, edited, file) =>
    ipcRenderer.send(IPC.documentState, title, edited, file),
  backup: (name, text) => ipcRenderer.send(IPC.backup, name, text),
  onMenu: (listener) => {
    const fn = (_e: unknown, command: MenuCommand) => listener(command);
    ipcRenderer.on(IPC.menu, fn);
    return () => ipcRenderer.removeListener(IPC.menu, fn);
  },
  onOpenFile: (listener) => {
    const fn = (_e: unknown, file: OpenedFile) => listener(file);
    ipcRenderer.on(IPC.openFile, fn);
    return () => ipcRenderer.removeListener(IPC.openFile, fn);
  },
  windowContext: () => ipcRenderer.invoke(IPC.context),
  licence: () => ipcRenderer.invoke(IPC.licence),
  onLicenceChange: (listener) => listen<LicenceInfo>(IPC.licenceChanged, listener),
  instances: () => ipcRenderer.invoke(IPC.instances),
  onInstancesChange: (listener) => listen<InstanceSummary[]>(IPC.instancesChanged, listener),
  probeInstance: (address) => ipcRenderer.invoke(IPC.probe, address),
  trustCertificate: (origin, fingerprint) => ipcRenderer.invoke(IPC.trust, origin, fingerprint),
  login: (origin) => ipcRenderer.invoke(IPC.login, origin),
  cancelLogin: () => ipcRenderer.send(IPC.cancelLogin),
  logout: (origin) => ipcRenderer.invoke(IPC.logout, origin),
  openInstance: (origin, file) => ipcRenderer.invoke(IPC.openInstance, origin, file),
  instanceFileShown: (file) => ipcRenderer.send(IPC.instanceFile, file),
  recents: () => ipcRenderer.invoke(IPC.recents),
  openRecent: (id, newWindow) => ipcRenderer.invoke(IPC.openRecent, id, newWindow),
  showHome: () => ipcRenderer.send(IPC.home),
  setEditorMenus: (menus) => ipcRenderer.send(IPC.editorMenus, menus),
  onEditorMenu: (listener) => listen<string>(IPC.editorMenuSelect, listener),
  saveToInstance: (origin, folder, text) =>
    ipcRenderer.invoke(IPC.saveToInstance, origin, folder, text),
  language: () => ipcRenderer.invoke(IPC.language),
  onLanguageChange: (listener) => listen<string>(IPC.languageChanged, listener),
  updates: () => ipcRenderer.invoke(IPC.updates),
  onUpdateChange: (listener) => listen<UpdateState>(IPC.updateChanged, listener),
  checkForUpdates: () => ipcRenderer.invoke(IPC.updateCheck),
  setUpdatePrefs: (patch) => ipcRenderer.invoke(IPC.updatePrefs, patch),
  downloadUpdate: () => ipcRenderer.invoke(IPC.updateDownload),
  cancelUpdate: () => ipcRenderer.send(IPC.updateCancel),
  dismissUpdate: (skip) => ipcRenderer.invoke(IPC.updateDismiss, skip),
  installUpdate: (now) => ipcRenderer.invoke(IPC.updateInstall, now),
  reportUpdateProblem: () => ipcRenderer.send(IPC.updateReport),
  grammarCheck: (input) => call(GRAMMAR_IPC.check, input),
  grammarStatus: () => call(GRAMMAR_IPC.status),
  grammarSetPrefs: (patch) => call(GRAMMAR_IPC.setPrefs, patch),
};

contextBridge.exposeInMainWorld('kumolysDesktop', bridge);
