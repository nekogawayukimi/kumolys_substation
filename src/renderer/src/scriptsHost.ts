import type {
  SubstationScriptInfo,
  SubstationScriptMeta,
  SubstationScriptsResponse,
} from '@kumolys/shared';
import type { HostScripts } from '@kumolys-web/apps/substation/lua/hostScripts';
import { inspectScript } from '@kumolys-web/apps/substation/lua/inspect';
import type { LocalScriptFile } from '../../shared/scripts';

/**
 * Scripts Lua de l'ordinateur (dossier des scripts, Préférences › Scripts), pour l'éditeur et
 * la fenêtre des préférences. Un fichier modifié hors de l'app est analysé de nouveau ici (dans
 * un Worker isolé) et le résultat gardé par le processus principal.
 */
const bridge = window.kumolysDesktop;

function toInfo(f: LocalScriptFile, meta: SubstationScriptMeta): SubstationScriptInfo {
  return {
    id: f.id,
    fileName: f.fileName,
    enabled: f.enabled,
    catalogId: null,
    meta,
    updateAvailable: false,
    updatedAt: f.modifiedAt,
  };
}

export const desktopScripts: HostScripts = {
  async list(): Promise<SubstationScriptsResponse> {
    const res = await bridge.scriptsList();
    const scripts: SubstationScriptInfo[] = [];
    for (const f of res.files) {
      let meta = f.meta;
      if (!meta) {
        meta = await inspectScript(await bridge.scriptsSource(f.id), f.fileName);
        await bridge.scriptsSaveMeta(f.id, meta).catch(() => undefined);
      }
      scripts.push(toInfo(f, meta));
    }
    // Sur l'ordinateur, aucune politique d'instance : chacun gère ses scripts.
    return { policy: 'everyone', limits: { timeoutSec: res.timeoutSec }, scripts };
  },
  source: (id) => bridge.scriptsSource(id),
  siblings: (id) => bridge.scriptsSiblings(id),
  add: async (fileName, source, meta) =>
    toInfo(await bridge.scriptsAdd(fileName, source, meta), meta),
  setEnabled: (id, enabled) => bridge.scriptsSetEnabled(id, enabled),
  remove: (id) => bridge.scriptsRemove(id),
  // Android n'a pas de fenêtre de préférences : « Gérer les scripts… » s'ouvre dans l'éditeur.
  ...(bridge.noPreferencesWindow
    ? {}
    : { openSettings: () => bridge.openPreferences('scripts') }),
};
