import type { SubstationScriptMeta } from '@kumolys/shared';

/** Script Lua du dossier des scripts (Préférences › Scripts). */
export interface LocalScriptFile {
  id: number;
  fileName: string;
  enabled: boolean;
  /** Dernière modification du fichier (ISO). */
  modifiedAt: string;
  /** Analyse déjà faite pour cette version du fichier, sinon null (l'interface la refait). */
  meta: SubstationScriptMeta | null;
}

export interface LocalScriptsList {
  folder: string;
  /** Durée maximale d'une exécution (secondes). */
  timeoutSec: number;
  files: LocalScriptFile[];
}

export const SCRIPTS_IPC = {
  list: 'scripts:list',
  source: 'scripts:source',
  siblings: 'scripts:siblings',
  saveMeta: 'scripts:save-meta',
  add: 'scripts:add',
  setEnabled: 'scripts:set-enabled',
  remove: 'scripts:remove',
  chooseFolder: 'scripts:choose-folder',
  openFolder: 'scripts:open-folder',
  setTimeout: 'scripts:set-timeout',
} as const;

export interface ScriptsBridge {
  scriptsList(): Promise<LocalScriptsList>;
  scriptsSource(id: number): Promise<string>;
  /** Autres fichiers .lua/.moon du dossier (pour `include`), par nom. */
  scriptsSiblings(id: number): Promise<Record<string, string>>;
  scriptsSaveMeta(id: number, meta: SubstationScriptMeta): Promise<void>;
  scriptsAdd(
    fileName: string,
    source: string,
    meta: SubstationScriptMeta,
  ): Promise<LocalScriptFile>;
  scriptsSetEnabled(id: number, enabled: boolean): Promise<void>;
  /** Le fichier part à la corbeille de l'ordinateur. */
  scriptsRemove(id: number): Promise<void>;
  /** Choisit un autre dossier ; null si annulé. */
  scriptsChooseFolder(): Promise<string | null>;
  scriptsOpenFolder(): Promise<void>;
  scriptsSetTimeout(sec: number): Promise<void>;
}
