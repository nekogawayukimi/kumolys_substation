import { useEffect, useMemo } from 'react';
import { useUiStore } from '../state/uiStore';
import { comboFromEvent, worksInTextField } from '../shortcuts/keys';
import { NATIVE_CLIPBOARD, markNativeClipboard } from './lineClipboard';
import { buildKeymap, profileBindings } from '../shortcuts/profiles';
import type { ShortcutContext } from '../shortcuts/actions';

/**
 * Raccourcis clavier de l'éditeur (Kumolys 1.1) : tous ceux de Moetomo et d'Aegisub, Moetomo
 * prioritaire en cas de conflit (sauf Ctrl+S et F2 qui enregistrent), personnalisables dans
 * Affichage › Raccourcis clavier (profils, contextes, import du hotkey.json d'Aegisub). Voir
 * shortcuts/actions.ts pour la liste des actions et leurs évènements.
 *
 * Ordre de recherche : le contexte du panneau qui a le focus (`data-ms-context`), puis
 * « Forme d'onde et lecture », « Global » et « Toujours », qui valent partout. Pendant la
 * saisie dans un champ, seules les actions prévues pour (Ctrl+Z, Ctrl+S…) se déclenchent, et
 * seulement avec Ctrl, Alt ou une touche F : une lettre seule s'écrit.
 */
export function useKeyboardShortcuts() {
  const activeId = useUiStore((s) => s.activeShortcutProfile);
  const custom = useUiStore((s) => s.shortcutProfiles);
  const keymap = useMemo(() => buildKeymap(profileBindings(activeId, custom)), [activeId, custom]);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      // Pendant la saisie d'un nouveau raccourci (fenêtre Raccourcis clavier).
      if (useUiStore.getState().shortcutsModalOpen) return;
      const combo = comboFromEvent(e);
      if (!combo) return;
      const active = document.activeElement as HTMLElement | null;
      const isTextField =
        active?.tagName === 'INPUT' ||
        active?.tagName === 'TEXTAREA' ||
        active?.tagName === 'SELECT' ||
        Boolean(active?.isContentEditable);
      const focused = active?.closest<HTMLElement>('[data-ms-context]')?.dataset.msContext as
        ShortcutContext | undefined;
      const order: ShortcutContext[] = [];
      for (const ctx of [focused, 'audio', 'global', 'always'] as const) {
        if (ctx && !order.includes(ctx)) order.push(ctx);
      }
      for (const ctx of order) {
        const action = keymap.get(ctx)?.get(combo);
        if (!action) continue;
        // Outils de positionnement : seulement quand le panneau ASS est affiché (sinon S, D, G…
        // gardent leur rôle de lecture de Moetomo).
        if (action.event === 'ms:ass-tool' && !useUiStore.getState().visiblePanels.includes('ass'))
          continue;
        if (isTextField && !(action.inText && worksInTextField(combo))) return;
        // Ctrl+C/X/V (et Ctrl+Maj+V) : on laisse le navigateur faire un vrai copier/coller,
        // reçu par useLineCommands (évènements copy/cut/paste, sans demander d'autorisation).
        if (NATIVE_CLIPBOARD[action.event] === combo) {
          markNativeClipboard(action.event);
          return;
        }
        e.preventDefault();
        document.dispatchEvent(
          action.detail === undefined
            ? new CustomEvent(action.event)
            : new CustomEvent(action.event, { detail: action.detail }),
        );
        return;
      }
    }
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [keymap]);
}
