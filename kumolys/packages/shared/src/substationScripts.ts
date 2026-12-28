// Scripts Lua de Substation (format Automation 4) : types partagés entre le serveur et l'éditeur.

/** Qui peut ajouter des scripts sur l'instance. */
export type SubstationScriptPolicy = 'everyone' | 'catalog' | 'nobody';
export const SUBSTATION_SCRIPT_POLICIES: readonly SubstationScriptPolicy[] = [
  'everyone',
  'catalog',
  'nobody',
];

/** Compatibilité lue à l'installation. */
export type SubstationScriptCompat = 'compatible' | 'partial' | 'incompatible';

export interface SubstationScriptCommand {
  /** Numéro de la commande dans le script (à partir de 1). */
  index: number;
  /** Nom, avec « / » pour les sous-menus (« Karaoké/Appliquer »). */
  name: string;
  description: string;
}

/** Ce que l'éditeur a lu dans le script en le chargeant. */
export interface SubstationScriptMeta {
  name: string;
  description: string;
  author: string;
  version: string;
  namespace: string;
  macros: SubstationScriptCommand[];
  /** Nombre de filtres d'export (pas encore proposés dans l'éditeur). */
  filters: number;
  compat: SubstationScriptCompat;
  /** Raisons d'une compatibilité partielle ou d'une incompatibilité. */
  compatNotes: string[];
}

export interface SubstationScriptInfo {
  id: number;
  fileName: string;
  enabled: boolean;
  /** Repris du catalogue de l'instance (id du catalogue), ou null : ajouté par la personne. */
  catalogId: number | null;
  meta: SubstationScriptMeta;
  /** Le catalogue a une version plus récente. */
  updateAvailable: boolean;
  updatedAt: string;
}

export interface SubstationScriptLimits {
  /** Durée maximale d'une exécution, en secondes. */
  timeoutSec: number;
}

export interface SubstationScriptsResponse {
  policy: SubstationScriptPolicy;
  limits: SubstationScriptLimits;
  scripts: SubstationScriptInfo[];
}

export interface SubstationCatalogScript {
  id: number;
  fileName: string;
  enabled: boolean;
  meta: SubstationScriptMeta;
  updatedAt: string;
}

export interface SubstationScriptAdminSettings {
  policy: SubstationScriptPolicy;
  limits: SubstationScriptLimits;
}

export const DEFAULT_SUBSTATION_SCRIPT_SETTINGS: SubstationScriptAdminSettings = {
  policy: 'catalog',
  limits: { timeoutSec: 60 },
};

/** Taille maximale d'un script (octets). */
export const MAX_SUBSTATION_SCRIPT_BYTES = 2 * 1024 * 1024;

/** Scripts ajoutés par une même personne : ils sont gardés en base, hors quota de Fichiers. */
export const MAX_SUBSTATION_SCRIPTS = 300;
export const MAX_SUBSTATION_SCRIPTS_BYTES = 50 * 1024 * 1024;
