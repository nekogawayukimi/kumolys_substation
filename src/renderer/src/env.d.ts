/// <reference types="vite/client" />
import type { DesktopBridge } from '../../shared/ipc';

declare global {
  interface Window {
    kumolysDesktop: DesktopBridge;
  }
  const __KUMOLYS_VERSION__: string;
}
export {};
