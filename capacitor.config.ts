import type { CapacitorConfig } from '@capacitor/cli';

/** Kumolys Substation pour Android (téléphone et tablette). */
const config: CapacitorConfig = {
  appId: 'app.kumolys.substation',
  appName: 'Kumolys Substation',
  webDir: 'out/mobile',
  android: {
    // Pages servies par l'app sur https://localhost : origine acceptée par le temps réel de
    // Kumolys avec un jeton d'appareil (jamais un cookie).
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  server: { androidScheme: 'https', hostname: 'localhost' },
};

export default config;
