import { N_ } from '../i18n';
/**
 * Modèle des menus du bureau : barre du haut (façon macOS) et menus contextuels.
 *
 * Une app au premier plan publie ses menus (Fichier, Édition, Affichage…) ; le bureau les
 * affiche dans sa barre du haut et les remplace dès qu'une autre fenêtre passe devant. Les apps
 * du bureau publient des actions (`onSelect`), celles qui tournent dans un cadre (Substation,
 * apps ArtCraft) une forme sérialisable (`WireMenu`) dont chaque entrée porte un identifiant
 * renvoyé au cadre quand on la choisit.
 */

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  disabled?: boolean;
  /** Coche devant l'entrée (option active). */
  checked?: boolean;
  /** Raccourci affiché à droite (« Ctrl+S »). */
  shortcut?: string;
  /** Trait de séparation avant l'élément. */
  separator?: boolean;
  /** Sous-menu (un niveau). */
  submenu?: MenuItem[];
}

/**
 * Rôle d'un menu publié : « window » et « help » rejoignent les menus Fenêtre et Aide du bureau,
 * quel que soit leur libellé (une app ArtCraft peut être dans une autre langue).
 */
export type MenuRole = 'window' | 'help';

/** Un menu de la barre du haut publié par une app. */
export interface AppMenu {
  label: string;
  items: MenuItem[];
  role?: MenuRole;
}

/** Forme sérialisable d'une entrée, échangée avec un cadre par `postMessage`. */
export interface WireItem {
  id: string;
  label: string;
  disabled?: boolean;
  checked?: boolean;
  shortcut?: string;
  separator?: boolean;
  submenu?: WireItem[];
}

export interface WireMenu {
  label: string;
  items: WireItem[];
  role?: MenuRole;
}

/** Bornes de ce qu'on accepte d'un cadre : assez pour PhotoCraft, pas de quoi bloquer le bureau. */
const MAX_MENUS = 16;
const MAX_ITEMS = 2000;
const MAX_LABEL = 120;

const str = (v: unknown, max = MAX_LABEL): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined;

function parseItems(raw: unknown, depth: number, budget: { left: number }): WireItem[] {
  if (!Array.isArray(raw)) return [];
  const out: WireItem[] = [];
  for (const entry of raw) {
    if (budget.left <= 0) break;
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const id = str(e.id, 200);
    const label = str(e.label);
    if (!id || !label) continue;
    budget.left -= 1;
    const item: WireItem = { id, label };
    if (e.disabled === true) item.disabled = true;
    if (e.checked === true) item.checked = true;
    if (e.separator === true) item.separator = true;
    const shortcut = str(e.shortcut, 40);
    if (shortcut) item.shortcut = shortcut;
    // Un seul niveau de sous-menu, comme la barre du bureau.
    if (depth === 0 && Array.isArray(e.submenu)) item.submenu = parseItems(e.submenu, 1, budget);
    out.push(item);
  }
  return out;
}

/** Lit les menus envoyés par un cadre ; ignore tout ce qui ne suit pas la forme attendue. */
export function parseWireMenus(raw: unknown): WireMenu[] {
  if (!Array.isArray(raw)) return [];
  const budget = { left: MAX_ITEMS };
  const menus: WireMenu[] = [];
  for (const m of raw.slice(0, MAX_MENUS)) {
    if (typeof m !== 'object' || m === null) continue;
    const raw = m as Record<string, unknown>;
    const label = str(raw.label, 40);
    if (!label) continue;
    const menu: WireMenu = { label, items: parseItems(raw.items, 0, budget) };
    if (raw.role === 'window' || raw.role === 'help') menu.role = raw.role;
    menus.push(menu);
  }
  return menus;
}

/** Menus d'une app → forme sérialisable (identifiant = chemin dans l'arbre, « 0.3.1 »). */
export function toWire(menus: AppMenu[]): WireMenu[] {
  const items = (list: MenuItem[], prefix: string): WireItem[] =>
    list.map((item, i) => {
      const id = `${prefix}.${i}`;
      const w: WireItem = { id, label: item.label };
      if (item.disabled || (!item.onSelect && !item.submenu)) w.disabled = true;
      if (item.checked) w.checked = true;
      if (item.shortcut) w.shortcut = item.shortcut;
      if (item.separator) w.separator = true;
      if (item.submenu) w.submenu = items(item.submenu, id);
      return w;
    });
  return menus.map((m, i) => ({
    label: m.label,
    items: items(m.items, String(i)),
    ...(m.role ? { role: m.role } : {}),
  }));
}

/** L'action d'un identifiant de `toWire`, si l'entrée existe encore et n'est pas désactivée. */
export function findAction(menus: AppMenu[], id: string): (() => void) | undefined {
  const [menuIndex, ...path] = id.split('.').map(Number);
  let list: MenuItem[] | undefined = menus[menuIndex ?? -1]?.items;
  let item: MenuItem | undefined;
  for (const i of path) {
    item = list?.[i];
    list = item?.submenu;
  }
  return item && !item.disabled ? item.onSelect : undefined;
}

/** Forme sérialisable → menus du bureau, chaque choix appelant `select(id)`. */
export function fromWire(menus: WireMenu[], select: (id: string) => void): AppMenu[] {
  const items = (list: WireItem[]): MenuItem[] =>
    list.map((w) => ({
      label: w.label,
      ...(w.disabled ? { disabled: true } : {}),
      ...(w.checked ? { checked: true } : {}),
      ...(w.shortcut ? { shortcut: w.shortcut } : {}),
      ...(w.separator ? { separator: true } : {}),
      ...(w.submenu ? { submenu: items(w.submenu) } : { onSelect: () => select(w.id) }),
    }));
  return menus.map((m) => ({
    label: m.label,
    items: items(m.items),
    ...(m.role ? { role: m.role } : {}),
  }));
}

/** Signature de ce qu'affichent des menus : republier seulement quand elle change. */
export function menusSignature(menus: AppMenu[] | null): string {
  return menus ? JSON.stringify(toWire(menus)) : '';
}

/** `extra` ajouté à la fin de `own`, séparé par un trait si les deux ont des entrées. */
function appendSection(own: MenuItem[], extra: MenuItem[]): MenuItem[] {
  if (!own.length || !extra.length) return [...own, ...extra];
  const [first, ...rest] = extra;
  return [...own, { ...first!, separator: true }, ...rest];
}

/**
 * Menus de l'app au premier plan : ceux qu'elle publie, dans son ordre, puis « Fenêtre » et
 * « Aide », toujours présents et complétés par le bureau (comme sur macOS).
 */
export function arrangeAppMenus(
  published: AppMenu[],
  windowItems: MenuItem[],
  helpItems: MenuItem[],
): AppMenu[] {
  const tail = [
    { label: N_('Fenêtre'), role: 'window', extra: windowItems },
    { label: N_('Aide'), role: 'help', extra: helpItems },
  ] as const;
  const joins = (m: AppMenu) => tail.find((t) => m.role === t.role || m.label === t.label);
  const out: AppMenu[] = published.filter((m) => !joins(m) && m.items.length);
  for (const { label, extra } of tail) {
    const own = published.filter((m) => joins(m)?.label === label).flatMap((m) => m.items);
    const items = appendSection(own, extra);
    if (items.length) out.push({ label, items });
  }
  return out;
}
