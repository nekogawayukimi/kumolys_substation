import { setNativeMenuHost } from '@kumolys-web/desktop/appMenus';
import type { WireItem, WireMenu } from '@kumolys-web/desktop/menus';
import { t as editorText } from '@kumolys-web/apps/substation/ui/lib/i18n';
import type { StringKey } from '@kumolys-web/apps/substation/ui/lib/i18n';
import { EDITOR_MENU_HOOK, type EditorMenu, type EditorMenuItem } from '../../shared/ipc';

/**
 * Une seule barre de menus (Yukimi, 1.1.1) : les menus de l'éditeur rejoignent ceux du
 * système (Fichier, Édition, Affichage ; Vidéo/Audio et Boîte à outils à la suite), et
 * l'éditeur n'affiche plus ni sa barre de menus ni son en-tête.
 */

/**
 * Entrées retirées : celles que le système a déjà (Nouveau, Ouvrir, Accueil, Enregistrer,
 * Annuler…), et, pour un fichier de l'app, l'import et le renommage (Yukimi, 1.1.1 : on ouvre
 * et on enregistre sous un autre nom avec les menus du système).
 */
const DUPLICATES: Record<'file' | 'edit', StringKey[]> = {
  file: [
    'menu.file.newSubtitle',
    'menu.file.openSubtitle',
    'menu.file.home',
    'menu.file.save',
    'menu.file.importSubtitles',
    'menu.file.renameProject',
  ],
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
  return menus.flatMap((m): EditorMenu[] => {
    const slot = slotOf(m.label);
    // Affichage › Langue : celle du système, commune à toutes les fenêtres (Yukimi, 1.1.2).
    const drop = new Set(
      slot === 'file' || slot === 'edit'
        ? DUPLICATES[slot].map((k) => editorText(k))
        : slot === 'view'
          ? [editorText('menu.language.label')]
          : [],
    );
    const items = convert(m.items, drop);
    if (slot !== 'file') return [{ slot, label: m.label, items }];
    // « Exporter » rejoint « Enregistrer sous… » (Yukimi, 1.1.1).
    const exportLabel = editorText('menu.file.export');
    const isExport = (i: EditorMenuItem) => i.label === exportLabel;
    const rest = items.filter((i) => !isExport(i));
    if (rest[0]) rest[0] = { ...rest[0], separator: false };
    return [
      {
        slot: 'save',
        label: m.label,
        items: items.filter(isExport).map((i) => ({ ...i, separator: false })),
      },
      { slot, label: m.label, items: rest },
    ];
  });
}

export function installNativeMenus(): void {
  const bridge = window.kumolysDesktop;
  setNativeMenuHost({
    publish: (menus) => bridge.setEditorMenus(menus ? toEditorMenus(menus) : null),
    onSelect: (listener) => {
      // Appelée par le processus principal avec un geste de l'utilisateur (sélecteurs de
      // fichiers) ; l'ancien canal reste écouté.
      const hook = window as unknown as Record<string, unknown>;
      hook[EDITOR_MENU_HOOK] = (id: unknown) => {
        if (typeof id === 'string') listener(id);
      };
      const off = bridge.onEditorMenu(listener);
      return () => {
        off();
        delete hook[EDITOR_MENU_HOOK];
      };
    },
  });
}
