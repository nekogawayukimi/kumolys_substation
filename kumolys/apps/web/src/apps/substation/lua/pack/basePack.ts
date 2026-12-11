// Pack « Outils de base » (Kumolys SubLime) : les outils de Substation en scripts Lua.

import type { StringKey } from '../../ui/lib/i18n/strings/fr';

/** Commandes du pack, dans l'ordre des macros du script (1 à 11) et du menu de Substation. */
export const BASE_PACK_COMMANDS = [
  { key: 'menu.tools.baguettisation', section: 'text' },
  { key: 'menu.tools.alignTopCenter', section: 'text' },
  { key: 'menu.tools.italicizeLine', section: 'text' },
  { key: 'menu.tools.uppercase', section: 'text' },
  { key: 'menu.tools.stripTags', section: 'text' },
  { key: 'menu.tools.stripHonorifics', section: 'text' },
  { key: 'menu.tools.sortChronological', section: 'timing' },
  { key: 'menu.tools.flagBadDuration', section: 'timing' },
  { key: 'menu.tools.detectOverlaps', section: 'timing' },
  { key: 'menu.tools.enforceMinGap', section: 'timing' },
  { key: 'menu.tools.frenchCorrections', section: 'review' },
] as const satisfies readonly { key: StringKey; section: 'text' | 'timing' | 'review' }[];

export const BASE_PACK_NAMESPACE = 'kumolys.outils-de-base';
export const BASE_PACK_FILE = 'outils-de-base.lua';
