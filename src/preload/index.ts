import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type DesktopBridge, type MenuCommand, type OpenedFile } from '../shared/ipc';

/** Pont exposé à l'interface (`window.kumolysDesktop`) : liste fermée, sans accès à Node. */
const bridge: DesktopBridge = {
  info: () => ipcRenderer.invoke(IPC.info),
  openFile: () => ipcRenderer.invoke(IPC.open),
  takePendingFile: () => ipcRenderer.invoke(IPC.pending),
  saveFile: (token, text) => ipcRenderer.invoke(IPC.save, token, text),
  saveFileAs: (name, text) => ipcRenderer.invoke(IPC.saveAs, name, text),
  setDocumentState: (title, edited) => ipcRenderer.send(IPC.documentState, title, edited),
  onMenu: (listener) => {
    const fn = (_e: unknown, command: MenuCommand) => listener(command);
    ipcRenderer.on(IPC.menu, fn);
    return () => ipcRenderer.removeListener(IPC.menu, fn);
  },
  onOpenFile: (listener) => {
    const fn = (_e: unknown, file: OpenedFile) => listener(file);
    ipcRenderer.on(IPC.openFile, fn);
    return () => ipcRenderer.removeListener(IPC.openFile, fn);
  },
};

contextBridge.exposeInMainWorld('kumolysDesktop', bridge);
