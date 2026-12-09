/**
 * Presse-papiers des lignes de la grille.
 *
 * Ctrl+C/X/V passent par les vrais évènements `copy`/`cut`/`paste` du navigateur : ils
 * marchent sans demander d'autorisation, dans le bureau Kumolys (cadre), dans l'app pour
 * ordinateur (qui refuse l'accès au presse-papiers par l'API asynchrone) et avec le menu
 * Édition (commun de Kumolys ou natif d'Electron), qui déclenchent les mêmes évènements.
 * Les entrées du clic droit, elles, utilisent `execCommand('copy')` ou l'API asynchrone, avec
 * un presse-papiers interne en dernier recours.
 */

/** Raccourci natif de chaque évènement : laissé au navigateur plutôt que simulé. */
export const NATIVE_CLIPBOARD: Record<string, string> = {
  'ms:copy-lines': 'Ctrl+C',
  'ms:cut-lines': 'Ctrl+X',
  'ms:paste-lines': 'Ctrl+V',
  'ms:paste-over-lines': 'Ctrl+Shift+V',
};

let pending: { event: string; at: number } | null = null;

/** Note quel raccourci vient d'être tapé (Ctrl+Maj+V donne le même `paste` que Ctrl+V). */
export function markNativeClipboard(event: string): void {
  pending = { event, at: Date.now() };
}

/** Raccourci tapé juste avant l'évènement natif reçu (sinon `null`). */
export function takeNativeIntent(): string | null {
  const p = pending;
  pending = null;
  return p && Date.now() - p.at < 1500 ? p.event : null;
}

let internal = '';

export function rememberClipboard(text: string): void {
  internal = text;
}

/** Copie un texte depuis une entrée de menu (geste de l'utilisateur en cours). */
export async function writeClipboard(text: string): Promise<void> {
  internal = text;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Pas d'accès (app de bureau, contexte non sécurisé) : le presse-papiers interne suffit
    // pour recoller dans Substation.
  }
}

/** Lit le presse-papiers depuis une entrée de menu ; à défaut, le presse-papiers interne. */
export async function readClipboard(): Promise<string> {
  try {
    const text = await navigator.clipboard.readText();
    if (text) return text;
  } catch {
    // Autorisation refusée : on se rabat sur la dernière copie faite dans Substation.
  }
  return internal;
}

/** Champ de saisie où copier/coller doit garder son comportement normal. */
export function isTextTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

/** Du texte est sélectionné à la souris ailleurs que dans la grille : copie normale. */
export function hasPageTextSelection(doc: Document): boolean {
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed || sel.toString().trim() === '') return false;
  const node = sel.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  return !el?.closest('[data-ms-grid]');
}
