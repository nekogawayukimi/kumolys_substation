// Scripts de l'ordinateur (app de bureau, SubLime) : fournis par l'hôte. Fichier à part, sans
// dépendance, pour que les réglages du cloud puissent s'en servir sans charger l'éditeur.

import type {
  SubstationScriptInfo,
  SubstationScriptMeta,
  SubstationScriptsResponse,
} from '@kumolys/shared';

/**
 * Scripts Lua de l'ordinateur, rangés dans un dossier ; la fenêtre « Gérer les scripts » ouvre
 * les préférences. Absent : scripts liés au compte de l'instance (cloud).
 */
export interface HostScripts {
  list(): Promise<SubstationScriptsResponse>;
  source(id: number): Promise<string>;
  /** Fichiers voisins du script (pour `include`). */
  siblings?(id: number): Promise<Record<string, string>>;
  add(fileName: string, source: string, meta: SubstationScriptMeta): Promise<SubstationScriptInfo>;
  setEnabled(id: number, enabled: boolean): Promise<void>;
  remove(id: number): Promise<void>;
  /**
   * Ouvre la fenêtre des préférences sur la section Scripts. Absent (Android, sans fenêtre de
   * préférences) : « Gérer les scripts… » ouvre la gestion dans l'éditeur.
   */
  openSettings?(): void;
}
