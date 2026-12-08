import {
  ACTIONS,
  ACTIONS_BY_ID,
  AEGISUB_ALWAYS_ALIASES,
  AEGISUB_CONTEXT,
  AEGISUB_RENAMES,
  CONTEXTS,
  type ShortcutAction,
  type ShortcutContext,
} from './actions';
import { fromAegisub, toAegisub } from './keys';

/** Raccourcis d'un profil : identifiant d'action → combinaisons. */
export type Bindings = Record<string, string[]>;

export interface CustomShortcutProfile {
  id: string;
  name: string;
  bindings: Bindings;
}

export const BUILTIN_PROFILES = ['substation', 'aegisub', 'moetomo'] as const;
export type BuiltinProfile = (typeof BUILTIN_PROFILES)[number];

export function isBuiltinProfile(id: string): id is BuiltinProfile {
  return (BUILTIN_PROFILES as readonly string[]).includes(id);
}

/** « Toujours », « Global » et « Forme d'onde et lecture » valent partout hors saisie : une
 *  même touche ne peut y servir qu'une fois. Les autres contextes ne se gênent qu'entre eux. */
const SHARED = new Set<ShortcutContext>(['always', 'global', 'audio']);

export function contextsCollide(a: ShortcutContext, b: ShortcutContext): boolean {
  return a === b || (SHARED.has(a) && SHARED.has(b));
}

/** Actions d'Aegisub qui l'emportent sur Moetomo (Ctrl+S et F2 enregistrent vraiment). */
const AEGISUB_WINS = new Set(['subtitle/save']);

function fromDefaults(pick: (x: ShortcutAction) => string[]): Bindings {
  const out: Bindings = {};
  for (const action of ACTIONS) out[action.id] = [...pick(action)];
  return out;
}

/** Action qui utilise déjà `combo` dans un contexte qui entre en conflit avec `context`. */
export function findConflict(
  bindings: Bindings,
  combo: string,
  context: ShortcutContext,
  exceptId?: string,
): ShortcutAction | undefined {
  for (const [id, combos] of Object.entries(bindings)) {
    if (id === exceptId) continue;
    const action = ACTIONS_BY_ID.get(id);
    if (!action || !combos.includes(combo)) continue;
    if (contextsCollide(action.context, context)) return action;
  }
  return undefined;
}

function removeCombo(bindings: Bindings, combo: string, context: ShortcutContext, keepId: string) {
  for (const [id, combos] of Object.entries(bindings)) {
    const action = ACTIONS_BY_ID.get(id);
    if (id === keepId || !action || !contextsCollide(action.context, context)) continue;
    bindings[id] = combos.filter((c) => c !== combo);
  }
}

let substationCache: Bindings | null = null;

/** Profil par défaut : Moetomo, complété par Aegisub là où la touche est libre. */
export function substationBindings(): Bindings {
  if (substationCache) return substationCache;
  const out = fromDefaults((x) => x.moetomo);
  for (const action of ACTIONS) {
    for (const combo of action.aegisub) {
      if (out[action.id]?.includes(combo)) continue;
      if (AEGISUB_WINS.has(action.id)) {
        removeCombo(out, combo, action.context, action.id);
        out[action.id] = [...(out[action.id] ?? []), combo];
      } else if (!findConflict(out, combo, action.context, action.id)) {
        out[action.id] = [...(out[action.id] ?? []), combo];
      }
    }
  }
  substationCache = out;
  return out;
}

export function builtinBindings(id: BuiltinProfile): Bindings {
  if (id === 'aegisub') return fromDefaults((x) => x.aegisub);
  if (id === 'moetomo') return fromDefaults((x) => x.moetomo);
  return substationBindings();
}

export function profileBindings(id: string, custom: CustomShortcutProfile[]): Bindings {
  if (isBuiltinProfile(id)) return builtinBindings(id);
  const found = custom.find((p) => p.id === id);
  if (!found) return substationBindings();
  // Une action ajoutée après la création du profil garde ses raccourcis par défaut s'ils sont
  // libres.
  const out: Bindings = { ...found.bindings };
  const defaults = substationBindings();
  for (const action of ACTIONS) {
    if (out[action.id]) continue;
    out[action.id] = (defaults[action.id] ?? []).filter(
      (c) => !findConflict(out, c, action.context, action.id),
    );
  }
  return out;
}

/** D'où vient un raccourci, pour la colonne « Origine ». */
export function comboOrigin(
  action: ShortcutAction,
  combo: string,
): 'both' | 'moetomo' | 'aegisub' | 'personal' {
  const m = action.moetomo.includes(combo);
  const g = action.aegisub.includes(combo);
  if (m && g) return 'both';
  if (m) return 'moetomo';
  if (g) return 'aegisub';
  return 'personal';
}

/** Table de déclenchement : contexte → combinaison → action. */
export function buildKeymap(bindings: Bindings): Map<ShortcutContext, Map<string, ShortcutAction>> {
  const map = new Map<ShortcutContext, Map<string, ShortcutAction>>();
  for (const ctx of CONTEXTS) map.set(ctx, new Map());
  for (const [id, combos] of Object.entries(bindings)) {
    const action = ACTIONS_BY_ID.get(id);
    if (!action) continue;
    const ctxMap = map.get(action.context);
    for (const combo of combos) if (!ctxMap?.has(combo)) ctxMap?.set(combo, action);
  }
  return map;
}

const AEGISUB_TO_CONTEXT: Record<string, ShortcutContext> = Object.fromEntries(
  Object.entries(AEGISUB_CONTEXT).map(([ours, theirs]) => [theirs, ours as ShortcutContext]),
);
// Les contextes « Video » et « Subtitle Grid » d'Aegisub partagent les mêmes commandes.

/** Lit un `hotkey.json` d'Aegisub. Les commandes inconnues de Substation sont ignorées. */
export function importAegisub(json: unknown): { bindings: Bindings; imported: number } {
  if (!json || typeof json !== 'object') throw new Error('invalid');
  const imported = new Map<string, string[]>();
  for (const [ctxName, commands] of Object.entries(json as Record<string, unknown>)) {
    const ctx = AEGISUB_TO_CONTEXT[ctxName];
    if (!ctx || !commands || typeof commands !== 'object') continue;
    for (const [cmd, rawCombos] of Object.entries(commands as Record<string, unknown>)) {
      if (!Array.isArray(rawCombos)) continue;
      let id: string | undefined;
      if (ctx === 'always') {
        id = Object.entries(AEGISUB_ALWAYS_ALIASES).find(([, name]) => name === cmd)?.[0];
      }
      id ??= AEGISUB_RENAMES[cmd] ?? cmd;
      if (!ACTIONS_BY_ID.has(id)) continue;
      const combos = rawCombos
        .filter((c): c is string => typeof c === 'string')
        .map(fromAegisub)
        .filter((c): c is string => !!c);
      imported.set(id, [...new Set([...(imported.get(id) ?? []), ...combos])]);
    }
  }
  if (imported.size === 0) throw new Error('empty');
  const bindings: Bindings = { ...substationBindings() };
  for (const [id, combos] of imported) bindings[id] = combos;
  // Les touches importées priment sur celles des actions propres à Substation.
  for (const [id, combos] of imported) {
    const action = ACTIONS_BY_ID.get(id);
    if (!action) continue;
    for (const combo of combos) {
      for (const [otherId, otherCombos] of Object.entries(bindings)) {
        const other = ACTIONS_BY_ID.get(otherId);
        if (otherId === id || imported.has(otherId) || !other) continue;
        if (contextsCollide(other.context, action.context) && otherCombos.includes(combo)) {
          bindings[otherId] = otherCombos.filter((c) => c !== combo);
        }
      }
    }
  }
  return { bindings, imported: imported.size };
}

/** Écrit un `hotkey.json` lisible par Aegisub (les actions propres à Substation y sont aussi). */
export function exportAegisub(bindings: Bindings): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  for (const action of ACTIONS) {
    const combos = bindings[action.id] ?? [];
    if (combos.length === 0) continue;
    const ctx = AEGISUB_CONTEXT[action.context];
    const name = AEGISUB_ALWAYS_ALIASES[action.id] ?? action.id;
    out[ctx] ??= {};
    out[ctx][name] = [...(out[ctx][name] ?? []), ...combos.map(toAegisub)];
  }
  return out;
}
