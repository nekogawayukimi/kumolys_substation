import type { DesktopBridge, UpdatePrefs } from '../shared/ipc';
import type { FontsBridge } from '../shared/fonts';
import type { ToolsBridge } from '../shared/tools';

/**
 * Fonctions de l'app de bureau pas encore disponibles sur Android : FFmpeg, Whisper et la
 * traduction IA locale (lot suivant), mises à jour intégrées (l'APK se met à jour depuis les
 * Releases du dépôt). Elles répondent « indisponible » sans planter l'interface.
 */
const unavailable = () => Promise.reject(new Error('Non disponible sur Android pour le moment.'));
const PREFS: UpdatePrefs = { auto: false, background: false, installOnQuit: false, skipped: [] };

/** Android ne donne pas accès à ses polices : polices du cloud et fournies seulement. */
export const androidFonts: FontsBridge = {
  fontsList: async () => [],
  fontsRead: unavailable,
  fontsStatus: async () => ({
    prefs: {
      attached: true,
      cloud: true,
      local: false,
      builtin: true,
      preferLocal: false,
      keepCloudCache: false,
    },
    localCount: 0,
    cacheBytes: 0,
  }),
  fontsSetPrefs: unavailable,
  fontsClearCache: async () => undefined,
  fontsRefresh: async () => 0,
  fontsSaveFolder: unavailable,
  fontsSaveZip: unavailable,
};

export const androidTools: ToolsBridge = {
  mediaStatus: async () => ({
    available: false,
    version: null,
    gpl: false,
    encoders: [],
    encoder: 'auto',
    auto: null,
    cacheLimit: 0,
    cacheLimits: [],
    usage: { copies: 0, peaks: 0, models: 0, total: 0 },
  }),
  mediaPrepare: async () => null,
  mediaPeaks: unavailable,
  setMediaPrefs: async () => undefined,
  clearCache: async () => undefined,
  openCacheFolder: () => undefined,
  whisperStatus: async () => ({
    available: false,
    version: null,
    models: [],
    accelerations: [],
    acceleration: 'cpu',
    auto: null,
    gpuName: null,
    cores: navigator.hardwareConcurrency || 1,
    modelsSize: 0,
  }),
  whisperTranscribe: unavailable,
  whisperDownload: unavailable,
  whisperRemove: unavailable,
  whisperAddModel: unavailable,
  setWhisperAcceleration: unavailable,
  aiStatus: async () => ({
    provider: null,
    model: null,
    keySet: false,
    keyEnd: null,
    keychain: true,
    keychainName: 'Android Keystore',
    keySource: 'instance',
  }),
  setAiPrefs: unavailable,
  setAiKey: unavailable,
  clearAiKey: unavailable,
  testAiKey: unavailable,
  aiTranslate: unavailable,
  // OCR des sous-titres : pas sur Android pour le moment (menus masqués).
  ocrSupported: false,
  ocrStatus: unavailable,
  ocrProbe: unavailable,
  ocrFrame: unavailable,
  ocrRun: unavailable,
  ocrDownload: unavailable,
  ocrRemove: unavailable,
  setOcrAcceleration: unavailable,
  ocrSaveBeside: unavailable,
  ocrChooseFolder: unavailable,
  ocrKeepAwake: unavailable,
  ocrRelease: () => undefined,
  ocrSleep: () => undefined,
  ocrImages: unavailable,
  tracksList: unavailable,
  tracksExtract: unavailable,
  tracksShare: unavailable,
  tracksChooseFolder: unavailable,
  tracksFolderOf: async () => null,
  tracksWrite: unavailable,
  tracksShowFolder: () => undefined,
  openPreferences: () => undefined,
  onToolsChange: () => () => undefined,
};

export const androidUpdates: Pick<
  DesktopBridge,
  | 'updates'
  | 'onUpdateChange'
  | 'checkForUpdates'
  | 'setUpdatePrefs'
  | 'downloadUpdate'
  | 'cancelUpdate'
  | 'dismissUpdate'
  | 'installUpdate'
  | 'reportUpdateProblem'
> = {
  updates: async () => ({
    state: { status: 'idle' },
    prefs: PREFS,
    keyFingerprint: '',
    installKind: 'apk',
  }),
  onUpdateChange: () => () => undefined,
  checkForUpdates: async () => ({ status: 'idle' }),
  setUpdatePrefs: async () => PREFS,
  downloadUpdate: unavailable,
  cancelUpdate: () => undefined,
  dismissUpdate: async () => undefined,
  installUpdate: unavailable,
  reportUpdateProblem: () => undefined,
};

/** Pas de Java sur Android : la grammaire passe par l'instance connectée (lib/grammar.ts). */
export const androidGrammar: Pick<
  DesktopBridge,
  'grammarCheck' | 'grammarStatus' | 'grammarSetPrefs'
> = {
  grammarCheck: async () => ({ engine: 'none', results: [] }),
  grammarStatus: async () => ({
    available: false,
    running: false,
    prefs: { alwaysLocal: false },
  }),
  grammarSetPrefs: async () => ({ alwaysLocal: false }),
};
