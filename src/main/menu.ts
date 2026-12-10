import { app, BrowserWindow, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import {
  EDITOR_MENU_HOOK,
  IPC,
  type EditorMenu,
  type EditorMenuItem,
  type MenuCommand,
} from '../shared/ipc';
import type { PreferencesSection } from '../shared/tools';
import { APP_LANGUAGES, SYSTEM_LANGUAGE } from '../shared/languages';
import { LOCAL_ORIGIN } from './protocol';
import { tr } from './texts';
import { PRODUCT_NAME, REPOSITORY, SUBLIME } from '../shared/edition';
import { guideUrl, showAbout } from './about';

/** Fenêtre d'un fichier d'instance (servie par l'adresse de son instance). */
const isInstanceWindow = (w: BrowserWindow) =>
  !w.webContents.getURL().startsWith(`${LOCAL_ORIGIN}/`);

type MenuArgs = [
  getWindow: () => BrowserWindow | null,
  showHome: () => void,
  openPreferences: (section?: PreferencesSection) => void,
  openFromKumolys: (target: BrowserWindow | null) => void,
];
let lastArgs: MenuArgs | undefined;
let updateReady: string | undefined;

/** Mise à jour prête : le menu le signale (« Installer la mise à jour X… »). */
export function setUpdateReady(version: string | undefined): void {
  if (version === updateReady) return;
  updateReady = version;
  if (lastArgs) buildMenu(...lastArgs);
}

/** Affichage › Langue : choix courant, langue détectée et ce qu'on fait d'un nouveau choix. */
let languageMenu: { choice: string; system: string; pick: (choice: string) => void } | undefined;

/** Langue choisie ou détectée : le menu Langue la coche (toutes les fenêtres, accueil compris). */
export function setLanguageMenu(
  choice: string,
  system: string,
  pick: (choice: string) => void,
): void {
  languageMenu = { choice, system, pick };
  if (lastArgs) buildMenu(...lastArgs);
}

function languageItem(): MenuItemConstructorOptions[] {
  if (!languageMenu) return [];
  const { choice, system, pick } = languageMenu;
  const systemLabel = APP_LANGUAGES.find((l) => l.code === system)?.label ?? system;
  return [
    {
      label: tr('Langue'),
      submenu: [
        {
          label: tr('Détecter la langue du système ({language})', { language: systemLabel }),
          type: 'radio',
          checked: choice === SYSTEM_LANGUAGE,
          click: () => pick(SYSTEM_LANGUAGE),
        },
        { type: 'separator' },
        ...APP_LANGUAGES.map((l): MenuItemConstructorOptions => ({
          label: l.label,
          type: 'radio',
          checked: choice === l.code,
          click: () => pick(l.code),
        })),
      ],
    },
  ];
}

/** Menus de l'éditeur publiés par chaque fenêtre (identifiant de ses webContents). */
const editorMenus = new Map<number, EditorMenu[]>();

const SLOTS = new Set(['save', 'file', 'edit', 'view', 'extra']);
const MAX_ITEMS = 2000;

function cleanItems(raw: unknown, depth: number, budget: { left: number }): EditorMenuItem[] {
  if (!Array.isArray(raw)) return [];
  const out: EditorMenuItem[] = [];
  for (const e of raw as Record<string, unknown>[]) {
    if (budget.left-- <= 0) break;
    if (!e || typeof e !== 'object') continue;
    if (typeof e.id !== 'string' || typeof e.label !== 'string' || !e.label) continue;
    const item: EditorMenuItem = { id: e.id.slice(0, 200), label: e.label.slice(0, 120) };
    if (e.disabled === true) item.disabled = true;
    if (e.checked === true) item.checked = true;
    if (e.separator === true) item.separator = true;
    if (depth === 0 && Array.isArray(e.submenu)) item.submenu = cleanItems(e.submenu, 1, budget);
    out.push(item);
  }
  return out;
}

/** Menus envoyés par une fenêtre : seulement la forme attendue, bornée. */
export function cleanEditorMenus(raw: unknown): EditorMenu[] | null {
  if (!Array.isArray(raw)) return null;
  const budget = { left: MAX_ITEMS };
  const out: EditorMenu[] = [];
  for (const m of raw.slice(0, 12) as Record<string, unknown>[]) {
    if (!m || typeof m !== 'object' || typeof m.label !== 'string' || !m.label) continue;
    if (typeof m.slot !== 'string' || !SLOTS.has(m.slot)) continue;
    out.push({
      slot: m.slot as EditorMenu['slot'],
      label: m.label.slice(0, 40),
      items: cleanItems(m.items, 0, budget),
    });
  }
  return out;
}

/** Menus de l'éditeur de cette fenêtre (`null` quand elle n'affiche plus de fichier). */
export function setEditorMenus(win: BrowserWindow, menus: EditorMenu[] | null): void {
  const id = win.webContents.id;
  if (menus && menus.length) editorMenus.set(id, menus);
  else editorMenus.delete(id);
  if (lastArgs) applyMenus(win);
}

export function forgetWindowMenus(id: number): void {
  editorMenus.delete(id);
}

/** Entrées de l'éditeur → entrées natives (sans raccourci : l'éditeur gère les siens). */
function nativeItems(win: BrowserWindow, items: EditorMenuItem[]): MenuItemConstructorOptions[] {
  const out: MenuItemConstructorOptions[] = [];
  for (const item of items) {
    if (item.separator && out.length) out.push({ type: 'separator' });
    out.push({
      label: item.label,
      enabled: !item.disabled,
      ...(item.checked ? { type: 'checkbox' as const, checked: true } : {}),
      ...(item.submenu
        ? { submenu: nativeItems(win, item.submenu) }
        : {
            // Avec un « geste de l'utilisateur » : sans lui, Chromium refuse d'ouvrir un
            // sélecteur de fichiers (Import vidéo locale…) depuis un menu du système.
            click: () => {
              if (win.isDestroyed()) return;
              void win.webContents
                .executeJavaScript(`window.${EDITOR_MENU_HOOK}?.(${JSON.stringify(item.id)})`, true)
                .catch(() => undefined);
            },
          }),
    });
  }
  return out;
}

/** `extra` à la suite de `own`, séparés par un trait. */
function join(
  own: MenuItemConstructorOptions[],
  extra: MenuItemConstructorOptions[],
): MenuItemConstructorOptions[] {
  if (!own.length || !extra.length) return [...own, ...extra];
  return [...own, { type: 'separator' }, ...extra];
}

/**
 * Une seule barre de menus, celle du système : sous macOS, celle de la fenêtre au premier
 * plan ; sous Windows et Linux, chaque fenêtre a la sienne.
 */
function applyMenus(changed?: BrowserWindow): void {
  if (!lastArgs) return;
  if (process.platform === 'darwin') {
    const focused = BrowserWindow.getFocusedWindow();
    if (changed && focused && changed !== focused) return;
    Menu.setApplicationMenu(Menu.buildFromTemplate(template(focused)));
    return;
  }
  const targets = changed ? [changed] : BrowserWindow.getAllWindows();
  for (const w of targets) {
    if (w.isDestroyed()) continue;
    if (editorMenus.has(w.webContents.id)) w.setMenu(Menu.buildFromTemplate(template(w)));
    else w.setMenu(Menu.getApplicationMenu());
  }
}

let focusHooked = false;

/** Menus natifs. Les commandes de l'éditeur passent à l'interface, qui les exécute. */
export function buildMenu(...args: MenuArgs): void {
  lastArgs = args;
  Menu.setApplicationMenu(Menu.buildFromTemplate(template(null)));
  if (process.platform === 'darwin' && !focusHooked) {
    focusHooked = true;
    app.on('browser-window-focus', () => applyMenus());
  }
  applyMenus();
}

function template(target: BrowserWindow | null): MenuItemConstructorOptions[] {
  const [getWindow, showHome, openPreferences, openFromKumolys] = lastArgs!;
  const editor = target ? (editorMenus.get(target.webContents.id) ?? null) : null;
  const slot = (name: EditorMenu['slot']) =>
    target ? (editor ?? []).filter((m) => m.slot === name) : [];
  const fromEditor = (name: EditorMenu['slot']) =>
    slot(name).flatMap((m) => nativeItems(target!, m.items));
  const updatesItem: MenuItemConstructorOptions = {
    label: updateReady
      ? tr('Installer la mise à jour {version}…', { version: updateReady })
      : tr('Rechercher des mises à jour…'),
    click: () => openPreferences('updates'),
  };
  const win = () => (target && !target.isDestroyed() ? target : getWindow());
  const send = (command: MenuCommand) => () => win()?.webContents.send(IPC.menu, command);
  const isMac = process.platform === 'darwin';
  const items: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              SUBLIME
                ? {
                    label: tr('À propos de {name}', { name: PRODUCT_NAME }),
                    click: () => void showAbout(win()),
                  }
                : { role: 'about' },
              updatesItem,
              { type: 'separator' },
              { label: tr('Préférences…'), accelerator: 'Cmd+,', click: () => openPreferences() },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    {
      label: tr('Fichier'),
      submenu: [
        { label: tr('Nouveau'), accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: tr('Ouvrir…'), accelerator: 'CmdOrCtrl+O', click: send('open') },
        // Fichiers des instances, ouverts dans l'éditeur de l'app (maquette 1.1.2) ; pas dans
        // Kumolys SubLime, sans instance.
        ...(SUBLIME
          ? []
          : [
              {
                label: tr('Ouvrir depuis Kumolys…'),
                accelerator: 'CmdOrCtrl+Shift+O',
                click: () => openFromKumolys(win()),
              },
            ]),
        { label: tr('Accueil'), accelerator: 'CmdOrCtrl+Shift+H', click: showHome },
        { type: 'separator' },
        // Ctrl+S et F2 enregistrent vraiment (demande de Yukimi).
        { label: tr('Enregistrer'), accelerator: 'CmdOrCtrl+S', click: send('save') },
        {
          label: tr('Enregistrer sous…'),
          accelerator: 'CmdOrCtrl+Shift+S',
          click: send('save-as'),
        },
        // Fichier de l'ordinateur envoyé sur une instance, puis co-édité (maquette 1.1.2).
        ...(!SUBLIME && editor && target && !isInstanceWindow(target)
          ? [{ label: tr('Enregistrer sur Kumolys…'), click: send('save-to-kumolys') }]
          : []),
        // Exporter juste sous « Enregistrer sous… », puis le reste du menu Fichier de l'éditeur.
        ...fromEditor('save'),
        ...(editor && slot('file').some((m) => m.items.length)
          ? [{ type: 'separator' } as const, ...fromEditor('file')]
          : []),
        { type: 'separator' },
        ...(isMac
          ? []
          : [
              {
                label: tr('Préférences…'),
                accelerator: 'Ctrl+,',
                click: () => openPreferences(),
              } as const,
              { type: 'separator' } as const,
            ]),
        // Ferme la fenêtre : s'il reste des modifications, le dialogue natif le demande.
        { label: tr('Fermer'), accelerator: 'CmdOrCtrl+W', click: () => win()?.close() },
        ...(isMac
          ? []
          : [{ type: 'separator' } as const, { role: 'quit', label: tr('Quitter') } as const]),
      ],
    },
    {
      label: tr('Édition'),
      submenu: [
        { role: 'undo', label: tr('Annuler|édition') },
        { role: 'redo', label: tr('Rétablir') },
        { type: 'separator' },
        { role: 'cut', label: tr('Couper') },
        { role: 'copy', label: tr('Copier') },
        { role: 'paste', label: tr('Coller') },
        { role: 'selectAll', label: tr('Tout sélectionner') },
        ...(editor ? [{ type: 'separator' } as const, ...fromEditor('edit')] : []),
      ],
    },
    {
      label: tr('Affichage'),
      submenu: editor
        ? // Le zoom est celui de l'éditeur (Zoomer, Dézoomer, Réinitialiser le zoom).
          join(fromEditor('view'), [
            ...languageItem(),
            { type: 'separator' },
            { role: 'togglefullscreen', label: tr('Plein écran') },
            ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
          ])
        : [
            {
              label: tr('Disposition Classique'),
              accelerator: 'Alt+1',
              click: send('layout-classique'),
            },
            { label: tr('Disposition Calage'), accelerator: 'Alt+2', click: send('layout-calage') },
            {
              label: tr('Disposition Positionnement'),
              accelerator: 'Alt+3',
              click: send('layout-positionnement'),
            },
            {
              label: tr('Disposition Relecture'),
              accelerator: 'Alt+4',
              click: send('layout-relecture'),
            },
            {
              label: tr('Panneau ASS'),
              accelerator: 'CmdOrCtrl+Shift+A',
              click: send('panel-ass'),
            },
            { type: 'separator' },
            { label: tr('Raccourcis clavier…'), click: send('shortcuts') },
            ...languageItem(),
            { type: 'separator' },
            { role: 'resetZoom', label: tr('Taille réelle') },
            { role: 'zoomIn', label: tr('Zoom avant') },
            { role: 'zoomOut', label: tr('Zoom arrière') },
            { type: 'separator' },
            { role: 'togglefullscreen', label: tr('Plein écran') },
            ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
          ],
    },
    // Vidéo/Audio, Boîte à outils : menus de l'éditeur, avant Fenêtre.
    ...slot('extra').map((m) => ({ label: m.label, submenu: nativeItems(target!, m.items) })),
    { role: 'windowMenu', label: tr('Fenêtre') },
    {
      role: 'help',
      label: tr('Aide'),
      submenu: [
        ...(isMac ? [] : [updatesItem, { type: 'separator' } as const]),
        ...(SUBLIME
          ? [
              {
                label: tr('Guide d’utilisation'),
                click: () => void shell.openExternal(guideUrl()),
              },
              {
                label: tr('Kumolys Substation sur GitHub'),
                click: () => void shell.openExternal(REPOSITORY),
              },
              {
                label: tr('Signaler un problème'),
                click: () => void shell.openExternal(`${REPOSITORY}/issues/new`),
              },
              ...(isMac
                ? []
                : [
                    { type: 'separator' } as const,
                    {
                      label: tr('À propos de {name}', { name: PRODUCT_NAME }),
                      click: () => void showAbout(win()),
                    },
                  ]),
            ]
          : [
              {
                label: tr('Kumolys Substation sur GitHub'),
                click: () => void shell.openExternal(REPOSITORY),
              },
            ]),
      ],
    },
  ];
  return items;
}
