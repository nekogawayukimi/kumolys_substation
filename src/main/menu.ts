import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { IPC, type MenuCommand } from '../shared/ipc';
import type { PreferencesSection } from '../shared/tools';
import { tr } from './texts';

let lastArgs:
  [() => BrowserWindow | null, () => void, (section?: PreferencesSection) => void] | undefined;
let updateReady: string | undefined;

/** Mise à jour prête : le menu le signale (« Installer la mise à jour X… »). */
export function setUpdateReady(version: string | undefined): void {
  if (version === updateReady) return;
  updateReady = version;
  if (lastArgs) buildMenu(...lastArgs);
}

/** Menus natifs. Les commandes de l'éditeur passent à l'interface, qui les exécute. */
export function buildMenu(
  getWindow: () => BrowserWindow | null,
  showHome: () => void,
  openPreferences: (section?: PreferencesSection) => void,
): void {
  lastArgs = [getWindow, showHome, openPreferences];
  const updatesItem: MenuItemConstructorOptions = {
    label: updateReady
      ? tr('Installer la mise à jour {version}…', { version: updateReady })
      : tr('Rechercher des mises à jour…'),
    click: () => openPreferences('updates'),
  };
  const send = (command: MenuCommand) => () => getWindow()?.webContents.send(IPC.menu, command);
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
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
        { label: tr('Accueil'), accelerator: 'CmdOrCtrl+Shift+H', click: showHome },
        { type: 'separator' },
        // Ctrl+S et F2 enregistrent vraiment (demande d'Idriss).
        { label: tr('Enregistrer'), accelerator: 'CmdOrCtrl+S', click: send('save') },
        {
          label: tr('Enregistrer sous…'),
          accelerator: 'CmdOrCtrl+Shift+S',
          click: send('save-as'),
        },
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
        { label: tr('Fermer'), accelerator: 'CmdOrCtrl+W', click: () => getWindow()?.close() },
        ...(isMac ? [] : [{ type: 'separator' } as const, { role: 'quit' } as const]),
      ],
    },
    {
      label: tr('Édition'),
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: tr('Affichage'),
      submenu: [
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
        { label: tr('Panneau ASS'), accelerator: 'CmdOrCtrl+Shift+A', click: send('panel-ass') },
        { type: 'separator' },
        { label: tr('Raccourcis clavier…'), click: send('shortcuts') },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
      ],
    },
    { role: 'windowMenu', label: tr('Fenêtre') },
    {
      role: 'help',
      label: tr('Aide'),
      submenu: [
        ...(isMac ? [] : [updatesItem, { type: 'separator' } as const]),
        {
          label: tr('Kumolys Substation sur GitHub'),
          click: () =>
            void shell.openExternal('https://github.com/nekogawayukimi/kumolys_substation'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
