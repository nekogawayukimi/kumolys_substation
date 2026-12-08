import { translate } from '@kumolys-web/i18n';
import { createMobileBridge } from '../../mobile/bridge';
import { installDesktopTexts, systemLanguage } from './language';

/**
 * Android : pose `window.kumolysDesktop` avant tout le reste (l'accueil et la connexion le
 * lisent au chargement), avec les textes de l'app dans la langue de l'appareil.
 */
installDesktopTexts();
const lang = systemLanguage();
window.kumolysDesktop = createMobileBridge((text) => translate(lang, text));
document.documentElement.classList.add('mb-android');
