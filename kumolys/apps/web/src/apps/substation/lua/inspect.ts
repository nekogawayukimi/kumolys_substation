// Lecture d'un script sans l'exécuter (nom, version, commandes, compatibilité), dans un Worker.
// Sans dépendance vers l'éditeur : les réglages du cloud s'en servent aussi.

import type { SubstationScriptMeta } from '@kumolys/shared';
import wasmUrl from 'wasmoon-lua5.1/dist/liblua5.1.wasm?url';

/** Réponses du Worker utiles ici (voir protocol.ts pour la liste complète). */
type InspectReply =
  | {
      type: 'inspected';
      meta: {
        name: string;
        description: string;
        author: string;
        version: string;
        namespace: string;
      };
      macros: { index: number; name: string; description: string }[];
      filters: unknown[];
    }
  | { type: 'error'; message: string }
  | { type: 'dialog'; id: number };

export function wasmUri(): string {
  return new URL(wasmUrl, globalThis.location?.href ?? 'http://localhost/').href;
}

export function spawn(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}

/** Ce qu'on peut dire d'un script sans l'exécuter. */
export function staticCompatNotes(source: string): {
  incompatible: string[];
  partial: string[];
} {
  const incompatible: string[] = [];
  const partial: string[] = [];
  const code = source.replace(/--\[(=*)\[[\s\S]*?\]\1\]|--[^\n]*/g, '');
  if (/\b(io\.popen|os\.execute)\b/.test(code)) incompatible.push('process');
  if (/require\s*\(?\s*["']ffi["']/.test(code)) partial.push('ffi');
  if (/DependencyControl|l0\.DependencyControl/.test(code)) partial.push('depctrl');
  if (/aegisub\.dialog\.(open|save)\b/.test(code)) partial.push('fileDialogs');
  return { incompatible, partial };
}

/** Charge le script dans un Worker et lit son nom, sa version et ses commandes. */
export function inspectScript(source: string, fileName: string): Promise<SubstationScriptMeta> {
  const notes = staticCompatNotes(source);
  const fallback = (extra: string[]): SubstationScriptMeta => ({
    name: fileName.replace(/\.(lua|moon)$/i, ''),
    description: '',
    author: '',
    version: '',
    namespace: '',
    macros: [],
    filters: 0,
    compat: 'incompatible',
    compatNotes: [...notes.incompatible, ...notes.partial, ...extra],
  });
  return new Promise((resolve) => {
    const worker = spawn();
    const timer = window.setTimeout(() => {
      worker.terminate();
      resolve(fallback(['timeout']));
    }, 15_000);
    worker.onmessage = (e: MessageEvent<InspectReply>) => {
      const msg = e.data;
      if (msg.type === 'inspected') {
        window.clearTimeout(timer);
        worker.terminate();
        const filtersOnly = msg.macros.length === 0 && msg.filters.length > 0;
        const partial = [...notes.partial, ...(filtersOnly ? ['filtersOnly'] : [])];
        resolve({
          name: msg.meta.name,
          description: msg.meta.description,
          author: msg.meta.author,
          version: msg.meta.version,
          namespace: msg.meta.namespace,
          macros: msg.macros.map((m) => ({
            index: m.index,
            name: m.name,
            description: m.description,
          })),
          filters: msg.filters.length,
          compat:
            notes.incompatible.length > 0
              ? 'incompatible'
              : partial.length > 0
                ? 'partial'
                : 'compatible',
          compatNotes: [...notes.incompatible, ...partial],
        });
      } else if (msg.type === 'error') {
        window.clearTimeout(timer);
        worker.terminate();
        resolve(fallback([`error:${msg.message}`]));
      } else if (msg.type === 'dialog') {
        // Un script qui ouvre une fenêtre au chargement : on répond « Annuler ».
        worker.postMessage({
          type: 'dialog-response',
          id: msg.id,
          response: { button: null, values: {} },
        });
      }
    };
    worker.postMessage({
      type: 'inspect',
      wasmUri: wasmUri(),
      source,
      fileName,
    });
  });
}
