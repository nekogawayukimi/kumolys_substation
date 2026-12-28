// Moteur des scripts Lua de Substation (format Automation 4).
//
// Un script = un état Lua 5.1 compilé en WebAssembly (wasmoon-lua5.1), isolé : pas d'accès au
// réseau, aux fichiers de la machine ni à la page. L'application lui fournit seulement ce que
// prévoit le format (la table `aegisub`, l'objet des sous-titres, `include`…) ; voir prelude.lua.
// Ce module ne dépend ni du DOM ni de React : il tourne dans un Worker (voir worker.ts) et dans
// les tests sous Node.

import { Lua } from 'wasmoon-lua5.1';
import preludeSource from './prelude.lua?raw';
import { rewriteGotoContinue } from './goto';
import type { LuaDoc, LuaEntry } from './doc';
import { checkRegex, regexMatch, regexReplace, regexSearch, unicodeCase } from './regex';

const includeModules = import.meta.glob<string>('./include/**/*.lua', {
  query: '?raw',
  import: 'default',
  eager: true,
});

// Compilateur MoonScript et LPeg en Lua pur : seulement pour les scripts .moon (voir vendor/).
const vendorModules = import.meta.glob<string>('./vendor/**/*.lua', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Fichiers d'inclusion fournis (`karaskel.lua`, `aegisub/util.lua`…), par nom relatif. */
export const BUILTIN_INCLUDES: Record<string, string> = Object.fromEntries(
  Object.entries(includeModules).map(([path, src]) => [path.replace(/^\.\/include\//, ''), src]),
);

const VENDOR_FILES: Record<string, string> = Object.fromEntries(
  Object.entries(vendorModules).map(([path, src]) => [path.replace(/^\.\//, ''), src]),
);

export interface DialogControl {
  class: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  label?: string;
  hint?: string;
  text?: string;
  value?: unknown;
  items?: string[];
  min?: number;
  max?: number;
  step?: number;
  [key: string]: unknown;
}

export interface DialogRequest {
  controls: DialogControl[];
  buttons: string[];
  /** Rôles des boutons : { ok: 'Appliquer', cancel: 'Annuler', … }. */
  buttonIds: Record<string, string>;
}

export interface DialogResponse {
  /** Libellé du bouton choisi ; null = fenêtre annulée. */
  button: string | null;
  values: Record<string, unknown>;
}

export interface TextStyle {
  fontname?: string;
  fontsize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikeout?: boolean;
  scale_x?: number;
  scale_y?: number;
  spacing?: number;
}

export interface VideoInfo {
  loaded: boolean;
  width: number;
  height: number;
  ar: number;
  arType: number;
}

/** Ce que l'application fournit au script pendant son exécution. */
export interface ScriptHost {
  /** Niveau 0-5 comme le format (−1 = sans niveau). */
  log(level: number, text: string): void;
  progress?(update: { percent?: number; task?: string; title?: string }): void;
  isCancelled?(): boolean;
  dialog(request: DialogRequest): Promise<DialogResponse>;
  /** Largeur, hauteur, descente, interligne externe (en pixels du script). */
  textExtents(style: TextStyle, text: string): [number, number, number, number];
  video?(): VideoInfo | null;
  /** Image ↔ temps ; null si aucune cadence connue. */
  frameFromMs?(ms: number): number | null;
  msFromFrame?(frame: number): number | null;
  keyframes?(): number[];
  audioSelection?(): { start: number; end: number } | null;
  /** Fichier voisin du script, pour `include` (null s'il n'existe pas). */
  readScriptFile?(name: string): string | null;
  fileName?(): string;
  projectProperties?(): Record<string, unknown>;
  decodePath?(kind: string): string | null;
  clipboardGet?(): string;
  clipboardSet?(text: string): void;
  /** Langue de l'interface (code, ex. « fr ») et édition (« substation » ou « sublime »). */
  language?(): string;
  edition?(): string;
  /** Message bref affiché à la fin du script, à la place du message habituel. */
  notify?(text: string): void;
}

export interface FeatureInfo {
  index: number;
  name: string;
  description: string;
}

export interface FilterInfo extends FeatureInfo {
  priority: number;
  hasConfig: boolean;
}

export interface ScriptMeta {
  name: string;
  description: string;
  author: string;
  version: string;
  namespace: string;
}

export interface RunResult {
  doc: LuaDoc;
  modified: boolean;
  /** Nouvelle sélection renvoyée par la macro (numéros de la liste du script). */
  selection?: number[];
  active?: number;
  /** Points d'annulation demandés par le script (dans l'ordre). */
  undoPoints: string[];
  cancelled: boolean;
}

export class ScriptError extends Error {
  constructor(
    message: string,
    readonly luaTrace?: string,
  ) {
    super(message);
    this.name = 'ScriptError';
  }
}

/** Prépare un source avant chargement : BOM retiré, `goto continue` réécrit en Lua 5.1. */
export function prepareSource(src: string): string {
  return rewriteGotoContinue(src.replace(/^\uFEFF/, ''));
}

// --- Conversion des valeurs Lua → JS -----------------------------------------------------------

interface LuaTableLike {
  $detach(dictType?: number): unknown;
  $destroy?(): void;
}

function isLuaTable(v: unknown): v is LuaTableLike {
  return typeof v === 'object' && v !== null && typeof (v as LuaTableLike).$detach === 'function';
}

/** Map (détachée de Lua) → tableau si clés 1..n, objet sinon. */
function fromLuaMap(v: unknown): unknown {
  if (!(v instanceof Map)) return v;
  const keys = [...v.keys()];
  const isArray =
    keys.length > 0 && keys.every((k) => typeof k === 'number' && Number.isInteger(k) && k >= 1);
  if (isArray) {
    const arr: unknown[] = [];
    for (const [k, val] of v as Map<number, unknown>) arr[k - 1] = fromLuaMap(val);
    return arr;
  }
  const obj: Record<string, unknown> = {};
  for (const [k, val] of v) obj[String(k)] = fromLuaMap(val);
  return obj;
}

/** Une table Lua vide arrive comme un objet vide : la ramener à un tableau. */
export function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

export function luaToJs(v: unknown): unknown {
  if (isLuaTable(v)) {
    const out = fromLuaMap(v.$detach(2));
    v.$destroy?.();
    return out;
  }
  return v;
}

function cleanError(err: unknown): ScriptError {
  const raw = err instanceof Error ? err.message : String(err);
  const [first, ...rest] = raw.split('\nstack traceback:');
  const message = first.replace(/^\[C\]:\?:\s*/, '').trim();
  return new ScriptError(message, rest.join('\n').trim() || undefined);
}

// --- Script chargé ------------------------------------------------------------------------------

export interface LoadOptions {
  /** Adresse du fichier liblua5.1.wasm (obligatoire dans un navigateur). */
  wasmUri?: string;
  /** Nom du fichier (pour les messages d'erreur et le choix Lua/MoonScript). */
  fileName: string;
  /** Appelé une fois le moteur prêt, juste avant la première ligne du script. */
  beforeScript?: () => void;
}

export class LuaScript {
  private host: ScriptHost;
  private busy = false;

  private constructor(
    private lua: Lua,
    host: ScriptHost,
    readonly meta: ScriptMeta,
    readonly macros: FeatureInfo[],
    readonly filters: FilterInfo[],
  ) {
    this.host = host;
  }

  /** Charge un script : exécute son corps (qui enregistre ses macros) et lit ses métadonnées. */
  static async load(source: string, host: ScriptHost, opts: LoadOptions): Promise<LuaScript> {
    const lua = await Lua.create(opts.wasmUri ? { customWasmUri: opts.wasmUri } : undefined);
    const holder: { host: ScriptHost } = { host };
    try {
      installHost(lua, holder);
      lua.ctx.__prelude = preludeSource;
      await lua.doString(
        'local f = assert(loadstring(__prelude, "@kumolys/prelude.lua")) __prelude = nil f()',
      );
      const isMoon = /\.moon$/i.test(opts.fileName);
      lua.ctx.__script_source = isMoon ? source.replace(/^\uFEFF/, '') : prepareSource(source);
      lua.ctx.__script_name = '@' + opts.fileName;
      opts.beforeScript?.();
      if (isMoon) {
        lua.ctx.__vendor = VENDOR_FILES;
        await lua.doString(
          '__script_source = __kumolys_compile_moon(__script_source, __vendor) __vendor = nil',
        );
      }
      await lua.doString(
        'local f, e = loadstring(__script_source, __script_name)\n' +
          '__script_source = nil\n' +
          'if not f then error(e, 0) end\n' +
          'f()',
      );
      const info = luaToJs(
        await lua.doString(
          `local r = __kumolys_registry
           local m, f = {}, {}
           for i, x in ipairs(r.macros) do m[i] = { name = x.name, description = x.description } end
           for i, x in ipairs(r.filters) do
             f[i] = { name = x.name, description = x.description, priority = x.priority, config = x.config ~= nil }
           end
           return {
             macros = m, filters = f,
             name = tostring(script_name or ''), description = tostring(script_description or ''),
             author = tostring(script_author or ''), version = tostring(script_version or ''),
             namespace = tostring(script_namespace or ''),
           }`,
        ),
      ) as {
        macros?: { name: string; description: string }[];
        filters?: { name: string; description: string; priority: number; config: boolean }[];
        name: string;
        description: string;
        author: string;
        version: string;
        namespace: string;
      };
      const script = new LuaScript(
        lua,
        host,
        {
          name: info.name || opts.fileName,
          description: info.description,
          author: info.author,
          version: info.version,
          namespace: info.namespace,
        },
        asArray<{ name: string; description: string }>(info.macros).map((m, i) => ({
          index: i + 1,
          ...m,
        })),
        asArray<{ name: string; description: string; priority: number; config: boolean }>(
          info.filters,
        ).map((f, i) => ({
          index: i + 1,
          name: f.name,
          description: f.description,
          priority: f.priority,
          hasConfig: f.config,
        })),
      );
      // Les appels de l'hôte passent toujours par `holder` : on peut changer d'hôte entre deux
      // exécutions (nouvelle vidéo, autre fenêtre…).
      Object.defineProperty(script, 'host', {
        get: () => holder.host,
        set: (h: ScriptHost) => {
          holder.host = h;
        },
      });
      return script;
    } catch (err) {
      lua.global.close();
      throw cleanError(err);
    }
  }

  setHost(host: ScriptHost): void {
    this.host = host;
  }

  /** Validation d'une macro (lecture seule) : true si elle peut s'appliquer. */
  async validate(
    index: number,
    doc: LuaDoc,
    selection: number[],
    active: number,
  ): Promise<boolean> {
    return this.exclusive(async () => {
      this.lua.ctx.__args = { doc, sel: selection, active };
      try {
        const r: unknown = await this.lua.doString(
          'local a = __args; __args = nil; return (__kumolys_validate(' +
            index +
            ', a.doc, a.sel, a.active))',
        );
        return r !== false;
      } catch (err) {
        throw cleanError(err);
      }
    });
  }

  /** Exécute une macro (kind 'macro') ou un filtre d'export (kind 'filter'). */
  async run(
    kind: 'macro' | 'filter',
    index: number,
    doc: LuaDoc,
    selection: number[],
    active: number,
    settings?: Record<string, unknown>,
  ): Promise<RunResult> {
    return this.exclusive(async () => {
      this.lua.ctx.__args = { doc, sel: selection, active, settings: settings ?? {} };
      let raw: unknown;
      try {
        raw = await this.lua.doString(
          `local a = __args; __args = nil
           local res = __kumolys_run(${JSON.stringify(kind)}, ${index}, a.doc, a.sel, a.active, a.settings)
           return res`,
        );
      } catch (err) {
        const e = cleanError(err);
        if (e.message.includes('__kumolys_cancel')) {
          return { doc, modified: false, undoPoints: [], cancelled: true };
        }
        throw e;
      }
      const out = luaToJs(raw) as {
        modified: boolean;
        n: number;
        lines?: LuaEntry[];
        ids?: (string | false)[];
        sel?: number[];
        active?: number;
        undo?: string[];
      };
      const n = out.n ?? 0;
      const lines = asArray<LuaEntry>(out.lines).slice(0, n);
      const ids = asArray<string | false>(out.ids).slice(0, n);
      for (const l of lines) {
        if (l && Array.isArray(l.extra)) l.extra = {};
      }
      return {
        doc: { lines, ids: Array.from({ length: n }, (_, i) => ids[i] ?? false), n },
        modified: !!out.modified,
        selection: out.sel === undefined ? undefined : asArray<number>(out.sel),
        active: out.active,
        undoPoints: asArray<string>(out.undo),
        cancelled: false,
      };
    });
  }

  close(): void {
    this.lua.global.close();
  }

  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (this.busy) throw new ScriptError('Ce script est déjà en cours d’exécution.');
    this.busy = true;
    try {
      return await fn();
    } finally {
      this.busy = false;
    }
  }
}

function installHost(lua: Lua, holder: { host: ScriptHost }): void {
  const h = () => holder.host;
  lua.ctx.__includes = BUILTIN_INCLUDES;
  lua.ctx.__host = {
    log: (level: number, text: string) => h().log(level, String(text ?? '')),
    progress_set: (p: number) => h().progress?.({ percent: p }),
    progress_task: (t: string) => h().progress?.({ task: t }),
    progress_title: (t: string) => h().progress?.({ title: t }),
    is_cancelled: () => h().isCancelled?.() ?? false,
    text_extents: (style: unknown, text: string) =>
      h().textExtents(luaToJs(style) as TextStyle, String(text ?? '')),
    video: () => {
      const v = h().video?.();
      return v
        ? { loaded: v.loaded, width: v.width, height: v.height, ar: v.ar, ar_type: v.arType }
        : null;
    },
    frame_from_ms: (ms: number) => h().frameFromMs?.(ms) ?? false,
    ms_from_frame: (f: number) => h().msFromFrame?.(f) ?? false,
    keyframes: () => h().keyframes?.() ?? [],
    audio_selection: () => h().audioSelection?.() ?? null,
    read_script_file: (name: string) => h().readScriptFile?.(name) ?? null,
    prepare_source: (src: string) => prepareSource(src),
    file_name: () => h().fileName?.() ?? '',
    project_properties: () => h().projectProperties?.() ?? {},
    decode_path: (kind: string) => h().decodePath?.(kind) ?? null,
    language: () => h().language?.() ?? null,
    edition: () => h().edition?.() ?? null,
    notify: (text: string) => h().notify?.(String(text ?? '')),
    upper: (text: string) => String(text ?? '').toUpperCase(),
  };
  lua.bindAsync('__host_dialog', async (controls: unknown, buttons: unknown, ids: unknown) => {
    const res = await h().dialog({
      controls: asArray<DialogControl>(luaToJs(controls)),
      buttons: asArray<string>(luaToJs(buttons)),
      buttonIds: (luaToJs(ids) as Record<string, string>) ?? {},
    });
    if (!res || res.button === null) return { cancelled: true };
    return { button: res.button, values: res.values };
  });
  lua.ctx.__kumolys_impl = {
    unicode_case: (kind: string, s: string) => unicodeCase(kind, s),
    re_compile: (pattern: string, flags: number) => checkRegex(pattern, flags),
    re_search: (pattern: string, flags: number, s: string, start: number) =>
      regexSearch(pattern, flags, s, start),
    re_match: (pattern: string, flags: number, s: string, start: number) =>
      regexMatch(pattern, flags, s, start),
    re_replace: (pattern: string, flags: number, repl: string, s: string, max: number) =>
      regexReplace(pattern, flags, repl, s, max),
    clipboard_get: () => h().clipboardGet?.() ?? '',
    clipboard_set: (t: string) => h().clipboardSet?.(t),
  };
}
