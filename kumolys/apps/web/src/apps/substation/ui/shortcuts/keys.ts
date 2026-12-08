/**
 * Combinaisons de touches (Kumolys 1.1, raccourcis Moetomo + Aegisub).
 *
 * Forme canonique : modificateurs dans l'ordre Ctrl, Alt, Maj puis la touche, séparés par « + »
 * (`Ctrl+Shift+S`, `KP_Add`, `Left`, `Space`). Les noms de touches sont ceux d'Aegisub, ce qui
 * rend l'import et l'export de son `hotkey.json` directs (Aegisub sépare par « - »). Cmd sur
 * macOS compte comme Ctrl, comme dans Aegisub.
 */

const CODE_NAMES: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'KP_Enter',
  NumpadAdd: 'KP_Add',
  NumpadSubtract: 'KP_Subtract',
  NumpadMultiply: 'KP_Multiply',
  NumpadDivide: 'KP_Divide',
  NumpadDecimal: 'KP_Decimal',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Tab: 'Tab',
  Escape: 'Escape',
  Minus: 'Minus',
  Equal: 'Equal',
  Comma: 'Comma',
  Period: 'Period',
  Slash: 'Slash',
  Semicolon: 'Semicolon',
  Quote: 'Quote',
  BracketLeft: 'BracketLeft',
  BracketRight: 'BracketRight',
  Backslash: 'Backslash',
  Backquote: 'Backquote',
};

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS']);

/** Nom de la touche principale d'un évènement clavier, ou `null` pour un modificateur seul. */
export function keyName(e: Pick<KeyboardEvent, 'key' | 'code'>): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  // Lettres : le caractère produit (AZERTY : la touche marquée Z donne bien « Z »).
  if (/^[a-z]$/i.test(e.key)) return e.key.toUpperCase();
  const code = e.code;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  // Chiffres : la position (AZERTY : Ctrl+1 sans Maj).
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `KP_${code.slice(6)}`;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  if (CODE_NAMES[code]) return CODE_NAMES[code];
  if (e.key === ' ') return 'Space';
  return e.key && e.key !== 'Unidentified' && e.key.length === 1 ? e.key.toUpperCase() : null;
}

export function comboFromEvent(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): string | null {
  const key = keyName(e);
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/** Remet une combinaison saisie à la main ou importée dans la forme canonique. */
export function normalizeCombo(combo: string, separator: '+' | '-' = '+'): string | null {
  const raw = combo.trim();
  if (!raw) return null;
  // La touche « - » ou « + » seule (Aegisub écrit « Ctrl-- » par exemple).
  const tokens = raw.split(separator);
  const mods = new Set<string>();
  let key = '';
  tokens.forEach((tok, i) => {
    const t = tok.trim();
    if (i === tokens.length - 1) {
      key = t === '' ? separator : t;
      return;
    }
    if (t === '') return;
    const m = t.toLowerCase();
    if (m === 'ctrl' || m === 'control' || m === 'cmd' || m === 'meta') mods.add('Ctrl');
    else if (m === 'alt' || m === 'option') mods.add('Alt');
    else if (m === 'shift' || m === 'maj') mods.add('Shift');
  });
  if (!key) return null;
  if (key.length === 1) key = key.toUpperCase();
  if (key === '+') key = 'Equal';
  if (key === '-') key = 'Minus';
  const parts = (['Ctrl', 'Alt', 'Shift'] as const).filter((m) => mods.has(m));
  return [...parts, key].join('+');
}

export function fromAegisub(combo: string): string | null {
  return normalizeCombo(combo, '-');
}

export function toAegisub(combo: string): string {
  return combo.split('+').join('-');
}

/** Vrai si la combinaison peut servir pendant la saisie dans un champ de texte. */
export function worksInTextField(combo: string): boolean {
  const parts = combo.split('+');
  const key = parts[parts.length - 1] ?? '';
  return parts.includes('Ctrl') || parts.includes('Alt') || /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
}

export interface KeyLabels {
  ctrl: string;
  alt: string;
  shift: string;
  space: string;
  enter: string;
  keypad: string;
  backspace: string;
  delete: string;
}

/** Libellé affiché (« Ctrl+Maj+S », « Pavé + », « ← »). */
export function displayCombo(combo: string, labels: KeyLabels): string {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return combo
    .split('+')
    .map((part) => {
      switch (part) {
        case 'Ctrl':
          return isMac ? '⌘' : labels.ctrl;
        case 'Alt':
          return isMac ? '⌥' : labels.alt;
        case 'Shift':
          return labels.shift;
        case 'Space':
          return labels.space;
        case 'Enter':
          return labels.enter;
        case 'Backspace':
          return labels.backspace;
        case 'Delete':
          return labels.delete;
        case 'Left':
          return '←';
        case 'Right':
          return '→';
        case 'Up':
          return '↑';
        case 'Down':
          return '↓';
        case 'KP_Add':
          return `${labels.keypad} +`;
        case 'KP_Subtract':
          return `${labels.keypad} −`;
        case 'KP_Multiply':
          return `${labels.keypad} ×`;
        case 'KP_Divide':
          return `${labels.keypad} ÷`;
        case 'KP_Enter':
          return `${labels.keypad} ${labels.enter}`;
        case 'Minus':
          return '-';
        case 'Equal':
          return '=';
        default:
          return part.startsWith('KP_') ? `${labels.keypad} ${part.slice(3)}` : part;
      }
    })
    .join('+');
}
