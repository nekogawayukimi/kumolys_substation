// Messages échangés entre l'éditeur et le Worker qui exécute un script Lua.

import type { LuaDoc } from './doc';
import type { DialogRequest, DialogResponse, FeatureInfo, FilterInfo, ScriptMeta } from './engine';

/** Police à charger dans le Worker pour `aegisub.text_extents`. */
export interface MeasureFont {
  fontName: string;
  bold: boolean;
  /** Adresse absolue du fichier de police, ou null : police de la machine, par son nom. */
  url: string | null;
  /** La police chargée est une vraie variante grasse (ne pas en synthétiser une). */
  distinctBold: boolean;
}

/** Ce que l'éditeur sait au moment de lancer le script. */
export interface RunEnv {
  fileName: string;
  frameRate: { numerator: number; denominator: number } | null;
  video: { width: number; height: number } | null;
  keyframes: number[];
  audioSelection: { start: number; end: number } | null;
  projectProperties: Record<string, unknown>;
  fonts: MeasureFont[];
  /** Fichiers voisins du script, pour `include` (nom → source). */
  files: Record<string, string>;
  /** Langue de l'interface et édition (voir `aegisub.kumolys`). */
  language?: string;
  edition?: string;
}

export type ToWorker =
  | {
      type: 'inspect';
      wasmUri?: string;
      source: string;
      fileName: string;
      language?: string;
      edition?: string;
    }
  | {
      type: 'run';
      wasmUri?: string;
      source: string;
      fileName: string;
      macro: number;
      doc: LuaDoc;
      selection: number[];
      active: number;
      env: RunEnv;
    }
  | { type: 'dialog-response'; id: number; response: DialogResponse };

export type FromWorker =
  | {
      type: 'inspected';
      meta: ScriptMeta;
      macros: FeatureInfo[];
      filters: FilterInfo[];
    }
  | { type: 'log'; level: number; text: string }
  | { type: 'notice'; text: string }
  | { type: 'progress'; percent?: number; task?: string; title?: string }
  | { type: 'dialog'; id: number; request: DialogRequest }
  | { type: 'not-applicable' }
  | {
      type: 'result';
      doc: LuaDoc;
      modified: boolean;
      selection?: number[];
      active?: number;
      undoPoints: string[];
      cancelled: boolean;
    }
  | { type: 'error'; message: string; trace?: string };
