import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type DesktopBridge,
  type InstanceSummary,
  type LicenceInfo,
  type MenuCommand,
  type OpenedFile,
  type UpdateState,
} from '../shared/ipc';

function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const fn = (_e: unknown, value: T) => listener(value);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

/** Pont exposé à l'interface (`window.kumolysDesktop`) : liste fermée, sans accès à Node. */
const bridge: DesktopBridge = {
  info: () => ipcRenderer.invoke(IPC.info),
  openFile: (newWindow) => ipcRenderer.invoke(IPC.open, newWindow),
  newWindow: (templateId) => ipcRenderer.send(IPC.newWindow, templateId),
  takePendingFile: () => ipcRenderer.invoke(IPC.pending),
  saveFile: (token, text) => ipcRenderer.invoke(IPC.save, token, text),
  saveFileAs: (name, text) => ipcRenderer.invoke(IPC.saveAs, name, text),
  setDocumentState: (title, edited, file) =>
    ipcRenderer.send(IPC.documentState, title, edited, file),
  backup: (name, text) => ipcRenderer.send(IPC.backup, name, text),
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
  windowContext: () => ipcRenderer.invoke(IPC.context),
  licence: () => ipcRenderer.invoke(IPC.licence),
  onLicenceChange: (listener) => listen<LicenceInfo>(IPC.licenceChanged, listener),
  instances: () => ipcRenderer.invoke(IPC.instances),
  onInstancesChange: (listener) => listen<InstanceSummary[]>(IPC.instancesChanged, listener),
  probeInstance: (address) => ipcRenderer.invoke(IPC.probe, address),
  trustCertificate: (origin, fingerprint) => ipcRenderer.invoke(IPC.trust, origin, fingerprint),
  login: (origin) => ipcRenderer.invoke(IPC.login, origin),
  cancelLogin: () => ipcRenderer.send(IPC.cancelLogin),
  logout: (origin) => ipcRenderer.invoke(IPC.logout, origin),
  openInstance: (origin, file) => ipcRenderer.invoke(IPC.openInstance, origin, file),
  instanceFileShown: (file) => ipcRenderer.send(IPC.instanceFile, file),
  recents: () => ipcRenderer.invoke(IPC.recents),
  openRecent: (id, newWindow) => ipcRenderer.invoke(IPC.openRecent, id, newWindow),
  showHome: () => ipcRenderer.send(IPC.home),
  updates: () => ipcRenderer.invoke(IPC.updates),
  onUpdateChange: (listener) => listen<UpdateState>(IPC.updateChanged, listener),
  checkForUpdates: () => ipcRenderer.invoke(IPC.updateCheck),
  setUpdatePrefs: (patch) => ipcRenderer.invoke(IPC.updatePrefs, patch),
  downloadUpdate: () => ipcRenderer.invoke(IPC.updateDownload),
  cancelUpdate: () => ipcRenderer.send(IPC.updateCancel),
  dismissUpdate: (skip) => ipcRenderer.invoke(IPC.updateDismiss, skip),
  installUpdate: (now) => ipcRenderer.invoke(IPC.updateInstall, now),
  reportUpdateProblem: () => ipcRenderer.send(IPC.updateReport),
};

contextBridge.exposeInMainWorld('kumolysDesktop', bridge);
