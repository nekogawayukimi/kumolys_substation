import { common } from './common';
import { admin } from './admin';
import { calendar } from './calendar';
import { code } from './code';
import { contacts } from './contacts';
import { craft } from './craft';
import { files } from './files';
import { fonts } from './fonts';
import { home } from './home';
import { images } from './images';
import { jsmydata } from './jsmydata';
import { mail } from './mail';
import { markdown } from './markdown';
import { media } from './media';
import { mfa } from './mfa';
import { nginx } from './nginx';
import { octozip } from './octozip';
import { pim } from './pim';
import { screens } from './screens';
import { settings } from './settings';
import { substation } from './substation';
import { torrent } from './torrent';
import { tracks } from './tracks';
import { terminal } from './terminal';
import type { Table } from './table';

/** Textes que plusieurs apps partagent (Enregistrer, Hors ligne…). */
export const COMMON_TABLE: Table = common;

/**
 * Traductions des apps, par dossier de `src/` : le test vérifie que chaque texte passé à `t()`
 * dans ce dossier a sa ligne (ici, dans `COMMON_TABLE` ou dans le catalogue du bureau).
 */
export const APP_TABLES: Record<string, Table> = {
  'apps/admin': admin,
  'apps/calendar': calendar,
  'apps/code': code,
  'apps/contacts': contacts,
  'apps/craft': craft,
  'apps/files': files,
  'apps/fonts': fonts,
  'apps/home': home,
  'apps/images': images,
  'apps/jsmydata': jsmydata,
  'apps/mail': mail,
  'apps/markdown': markdown,
  'apps/media': media,
  mfa,
  'apps/nginx': nginx,
  'apps/octozip': octozip,
  'apps/pim': pim,
  'apps/terminal': terminal,
  desktop: screens,
  login: screens,
  setup: screens,
  sso: screens,
  public: screens,
  touch: screens,
  notifications: screens,
  editor: screens,
  'App.tsx': screens,
  'apps/AppearanceEditor.tsx': screens,
  'apps/Avatar.tsx': screens,
  'apps/Presence.tsx': screens,
  'apps/ui.tsx': screens,
  'apps/settings': settings,
  'apps/substation/fonts': fonts,
  'apps/substation/tracks': tracks,
  'apps/substation/SubstationHome.tsx': substation,
  'apps/substation/SubstationPage.tsx': substation,
  'apps/substation/SubstationWindow.tsx': substation,
  'apps/substation/templates.ts': substation,
  'apps/torrent': torrent,
};
