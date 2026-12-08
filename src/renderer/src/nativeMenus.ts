import { setNativeMenuHost } from '@kumolys-web/desktop/appMenus';
import type { WireItem, WireMenu } from '@kumolys-web/desktop/menus';
import { t as editorText } from '@kumolys-web/apps/substation/ui/lib/i18n';
import type { StringKey } from '@kumolys-web/apps/substation/ui/lib/i18n';
import type { EditorMenu, EditorMenuItem } from '../../shared/ipc';

/**
 * Une seule barre de menus (Idriss, 1.1.1) : les menus de l'éditeur rejoignent ceux du
 * système (Fichier, Édition, Affichage ; Vidéo/Audio et Boîte à outils à la suite), et
 * l'éditeur n'affiche plus ni sa barre de menus ni son en-tête.
 */

/** Entrées que le système a déjà (Nouveau, Ouvrir, Accueil, Enregistrer, Annuler…). */
const DUPLICATES: Record<'file' | 'edit', StringKey[]> = {
  file: ['menu.file.newSubtitle', 'menu.file.openSubtitle', 'menu.file.home', 'menu.file.save'],
  edit: ['menu.edit.undo', 'menu.edit.redo', 'menu.edit.selectAll'],
};

function slotOf(label: string): EditorMenu['slot'] {
  if (label === editorText('menu.file.label')) return 'file';
  if (label === editorText('menu.edit.label')) return 'edit';
  if (label === editorText('menu.view.label')) return 'view';
  return 'extra';
}

function convert(items: WireItem[], drop: Set<string>): EditorMenuItem[] {
  const out: EditorMenuItem[] = [];
  let pendingSeparator = false;
  for (const w of items) {
    if (drop.has(w.label)) {
      pendingSeparator ||= w.separator === true;
      continue;
    }
    const item: EditorMenuItem = { id: w.id, label: w.label };
    if (w.disabled) item.disabled = true;
    if (w.checked) item.checked = true;
    if ((w.separator || pendingSeparator) && out.length) item.separator = true;
    pendingSeparator = false;
    if (w.submenu) item.submenu = convert(w.submenu, new Set());
    out.push(item);
  }
  return out;
}

export function toEditorMenus(menus: WireMenu[]): EditorMenu[] {
  return menus.map((m) => {
    const slot = slotOf(m.label);
    const drop = new Set(
      slot === 'file' || slot === 'edit' ? DUPLICATES[slot].map((k) => editorText(k)) : [],
    );
    return { slot, label: m.label, items: convert(m.items, drop) };
  });
}

export function installNativeMenus(): void {
  const bridge = window.kumolysDesktop;
  setNativeMenuHost({
    publish: (menus) => bridge.setEditorMenus(menus ? toEditorMenus(menus) : null),
    onSelect: (listener) => bridge.onEditorMenu(listener),
  });
}
