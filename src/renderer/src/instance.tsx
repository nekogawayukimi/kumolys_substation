import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import { configureRealtime } from '@kumolys-web/realtime';
import { SubstationLauncher } from '@kumolys-web/apps/substation/SubstationHome';
import { SubstationPage } from '@kumolys-web/apps/substation/SubstationPage';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import '@kumolys-web/desktop-dialogs.css';
import './desktop.css';
import type { InstanceFile, WindowContext } from '../../shared/ipc';
import { installSubstationHost } from './host';
import { installDesktopTexts, loadAppLanguage, useAppLanguage } from './language';
import { installNativeMenus } from './nativeMenus';

/**
 * Fenêtre d'une instance : l'accueil de Substation du cloud, puis le fichier choisi en
 * co-édition, avec le même code que dans le navigateur.
 */
const bridge = window.kumolysDesktop;
installDesktopTexts();
installNativeMenus();
installSubstationHost({ instance: true });

function InstanceApp({ ctx }: { ctx: WindowContext }) {
  const [file, setFile] = useState<InstanceFile | undefined>(ctx.file);
  useEffect(() => {
    bridge.instanceFileShown(file ?? null);
  }, [file]);
  if (!file)
    return (
      <SubstationLauncher
        mode="home"
        userName={ctx.userName}
        onOpen={(f) => setFile({ space: f.space, path: f.path, name: f.name })}
      />
    );
  return <SubstationPage space={file.space} path={file.path} name={file.name} />;
}

function Root({ ctx, language }: { ctx: WindowContext; language: string }) {
  return (
    <LanguageProvider language={useAppLanguage(language)}>
      <InstanceApp ctx={ctx} />
    </LanguageProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
void Promise.all([bridge.windowContext(), loadAppLanguage()]).then(([ctx, language]) => {
  if (ctx.origin) configureRealtime(ctx.origin);
  createRoot(root).render(
    <StrictMode>
      <Root ctx={ctx} language={language} />
    </StrictMode>,
  );
});
