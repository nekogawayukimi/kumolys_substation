import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { IPC, type MenuCommand } from '../shared/ipc';

/** Menus natifs. Les commandes de l'éditeur passent à l'interface, qui les exécute. */
export function buildMenu(getWindow: () => BrowserWindow | null): void {
  const send = (command: MenuCommand) => () => getWindow()?.webContents.send(IPC.menu, command);
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { label: 'Rechercher des mises à jour…', click: send('preferences-updates') },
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
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { type: 'separator' },
        // Ctrl+S et F2 enregistrent vraiment (demande d'Idriss).
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Enregistrer sous…', accelerator: 'CmdOrCtrl+Shift+S', click: send('save-as') },
        { type: 'separator' },
        { label: 'Fermer', accelerator: 'CmdOrCtrl+W', click: send('close') },
        ...(isMac ? [] : [{ type: 'separator' } as const, { role: 'quit' } as const]),
      ],
    },
    {
      label: 'Édition',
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
      label: 'Affichage',
      submenu: [
        { label: 'Disposition Classique', accelerator: 'Alt+1', click: send('layout-classique') },
        { label: 'Disposition Calage', accelerator: 'Alt+2', click: send('layout-calage') },
        {
          label: 'Disposition Positionnement',
          accelerator: 'Alt+3',
          click: send('layout-positionnement'),
        },
        { label: 'Disposition Relecture', accelerator: 'Alt+4', click: send('layout-relecture') },
        { label: 'Panneau ASS', accelerator: 'CmdOrCtrl+Shift+A', click: send('panel-ass') },
        { type: 'separator' },
        { label: 'Raccourcis clavier…', click: send('shortcuts') },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        ...(isMac
          ? []
          : [
              { label: 'Rechercher des mises à jour…', click: send('preferences-updates') },
              { type: 'separator' } as const,
            ]),
        {
          label: 'Kumolys Substation sur GitHub',
          click: () =>
            void shell.openExternal('https://github.com/nekogawayukimi/kumolys_substation'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
