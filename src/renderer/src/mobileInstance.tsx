import './mobileInstall';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App as CapApp } from '@capacitor/app';
import { LanguageProvider } from '@kumolys-web/i18n';
import { excludeBuiltinFonts } from '@kumolys-web/fonts/library';
import { configureRealtime } from '@kumolys-web/realtime';
import { SubstationLauncher } from '@kumolys-web/apps/substation/SubstationHome';
import { SubstationPage } from '@kumolys-web/apps/substation/SubstationPage';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import '@kumolys-web/desktop-dialogs.css';
import './desktop.css';
import './mobile.css';
import './sublime.css';
import type { InstanceFile, WindowContext } from '../../shared/ipc';
import { installInstanceFetch } from '../../mobile/bridge';
import { systemLanguage } from './language';

/**
 * Android, page d'une instance : l'accueil de Substation du cloud, puis le fichier choisi en
 * co-édition, avec le même code que dans le navigateur. Le jeton d'appareil passe par la
 * partie native (API, vidéo) et par la poignée de main du temps réel.
 */
const bridge = window.kumolysDesktop;

function InstanceApp({ ctx }: { ctx: WindowContext }) {
  const [file, setFile] = useState<InstanceFile | undefined>(ctx.file);
  useEffect(() => {
    bridge.instanceFileShown(file ?? null);
  }, [file]);
  // Bouton Retour d'Android : fichier → accueil de l'instance → accueil de l'app.
  useEffect(() => {
    const sub = CapApp.addListener('backButton', () => {
      const lineBack = document.querySelector<HTMLButtonElement>('.ms-phone--line .ms-phone__back');
      if (lineBack) lineBack.click();
      else if (file) setFile(undefined);
      else bridge.showHome();
    });
    return () => void sub.then((s) => s.remove());
  }, [file]);
  if (!file)
    return (
      <div className="mb-instance-home">
        <button type="button" className="mb-back mb-back--float" onClick={() => bridge.showHome()}>
          ‹
        </button>
        <SubstationLauncher
          mode="home"
          userName={ctx.userName}
          onOpen={(f) => setFile({ space: f.space, path: f.path, name: f.name })}
        />
      </div>
    );
  return (
    <SubstationPage
      space={file.space}
      path={file.path}
      name={file.name}
      onClose={() => setFile(undefined)}
    />
  );
}

// Kozuka Gothic n'est pas livrée (police commerciale, dépôt public).
excludeBuiltinFonts(['kozuka']);

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
void bridge.windowContext().then(async (ctx) => {
  if (!ctx.origin) return bridge.showHome();
  try {
    const token = await installInstanceFetch(ctx.origin);
    configureRealtime(ctx.origin, token);
  } catch {
    return bridge.showHome();
  }
  createRoot(root).render(
    <StrictMode>
      <LanguageProvider language={systemLanguage()}>
        <InstanceApp ctx={ctx} />
      </LanguageProvider>
    </StrictMode>,
  );
});
