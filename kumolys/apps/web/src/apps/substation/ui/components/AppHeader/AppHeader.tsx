import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import type { SubtitleFormat, SubtitleProject } from '@kumolys/subtitle-core';
import { effectiveTimeUnit, useUiStore } from '../../state/uiStore';
import { useAuthStore } from '../../state/authStore';
import { AiSettingsModal } from '../AiSettingsModal/AiSettingsModal';
import { CpsPresetsModal } from '../CpsPresetsModal/CpsPresetsModal';
import { KumolysMediaPicker } from '../../../KumolysMediaPicker';
import { askHost, hostedInDesktop, SUBSTATION_HOST } from '../../../hostBridge';
import { CollaboratorAvatars } from '../CollaboratorAvatars/CollaboratorAvatars';
import {
  getLanguagePreference,
  setLanguage,
  SUPPORTED_LANGUAGES,
  SYSTEM_LANGUAGE_CODE,
  detectSystemLanguage,
} from '../../lib/language';
import { clampMenuPosition } from '../../lib/menuPosition';
import { useHostMenuBar } from '../../../../../desktop/appMenus';
import { substationHost } from '../../../hostServices';
import { useToolbarSlot } from '../../../toolbarSlot';
import type { AppMenu, MenuItem as HostMenuItem } from '../../../../../desktop/menus';
import { pickLocalMediaFile } from '../../lib/localMediaFileHandle';
import { t, type StringKey } from '../../lib/i18n';
import { useSubstationEnv } from '../../../SubstationContext';
import { applyLayout, resetLayout, togglePanel } from '../../layout/EditorLayout';
import { keyLabels } from '../ShortcutsModal/ShortcutsModal';
import { displayCombo } from '../../shortcuts/keys';
import { PANEL_IDS, PRESET_IDS } from '../../layout/presets';
import { OPEN_TRACKS_EVENT } from '../../../tracks/TracksHost';
import { usePgsStore } from '../../../tracks/pgsImport';
import { menuCommands, useScriptsStore } from '../../state/scriptsStore';
import { BASE_PACK_COMMANDS, BASE_PACK_NAMESPACE } from '../../../lua/pack/basePack';
import { SUBLIME } from '../../../edition';

interface MenuItemDef {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Titre de section (non cliquable), précédé d'un trait sauf en tête de menu. */
  heading?: boolean;
}

/** Titre de section d'un menu (Boîte à outils réorganisée, Yukimi, 10/12/2026). */
const menuHeading = (label: string): MenuItemDef => ({ label, onSelect: () => {}, heading: true });

/** Sous-menu imbriqué (ex. « Exporter » dans Fichier, Corrigé 12/09/2026 — regroupe les
 * formats d'export qui polluaient auparavant le menu Fichier à plat). Un seul niveau de
 * profondeur est pris en charge : un sous-menu ne peut pas lui-même contenir de sous-menu. */
interface MenuSubmenuDef {
  label: string;
  submenu: MenuItemDef[];
  disabled?: boolean;
  /** Classe CSS additionnelle sur le flyout de CE sous-menu (ex. taille réduite + défilement
   * pour le sous-menu Langue, imbriqué dans Affichage depuis le 14/09/2026, sur demande — voir
   * `ms-menu-dropdown--scrollable-sub` dans theme.css). Absente : comportement inchangé pour
   * tous les autres sous-menus. */
  dropdownClassName?: string;
}

type MenuEntry = MenuItemDef | MenuSubmenuDef;

function isSubmenuEntry(entry: MenuEntry): entry is MenuSubmenuDef {
  return 'submenu' in entry;
}

interface MenuDef {
  label: string;
  items: MenuEntry[];
  /** Classe CSS additionnelle sur le conteneur `.ms-menu-dropdown` de CE menu (ex. défilement
   * pour le menu Langue, devenu long — voir `ms-menu-dropdown--scrollable` dans theme.css,
   * Ajouté 14/09/2026, sur demande). Absente : comportement inchangé pour tous les autres
   * menus. */
  dropdownClassName?: string;
}

interface Props {
  /** Nom du projet courant, affiché à côté du nom du logiciel. Absent sur l'accueil. */
  projectName?: string;
  /** Projet courant (pour l'export) — absent sur l'accueil, où import/export n'ont pas de sens. */
  project?: SubtitleProject | null;
  onImportFile?: (filename: string, content: string) => void;
  onExport?: (format: SubtitleFormat) => void;
  /** Définit le média Kumolys partagé du projet (§5.3) — absent sur l'accueil. Une chaîne vide
   *  le ferme (voir `closeVideo` dans le menu Vidéo/Audio, Ajouté 14/09/2026). */
  onSetVideoUrl?: (url: string, path?: { space: string; path: string }) => void;
  /** Renomme le projet (§5.1) — absent sur l'accueil. */
  onRenameProject?: (name: string) => void;
  /** Fichier vidéo local choisi (menu Vidéo/Audio → Import vidéo locale, Déplacé 12/09/2026
   *  depuis un bandeau dans VideoPreview, puis 14/09/2026 du menu Fichier vers le nouveau menu
   *  Vidéo/Audio, voir §5.3) — absent sur l'accueil. `handle` (Ajouté 21/09/2026, sur demande :
   *  rechargement automatique, voir lib/localMediaFileHandle.ts) : le `FileSystemFileHandle`
   *  RÉUTILISABLE renvoyé par le sélecteur natif de la File System Access API sur Chromium
   *  (`triggerLocalVideoImport` ci-dessous), pour que EditorPage.tsx puisse le mémoriser en vue
   *  d'un rechargement automatique la prochaine fois — absent (`undefined`) quand le fichier
   *  vient du `<input type="file">` classique (API indisponible sur ce navigateur, ou annulée). */
  onLocalVideoFileSelected?: (file: File, handle?: FileSystemFileHandle | null) => void;
  /** Retire le fichier vidéo local en cours — absent sur l'accueil. */
  onClearLocalVideo?: () => void;
  /** Utilisé par le menu Vidéo/Audio (Modifié 14/09/2026) : active « Fermer la vidéo » quand une
   *  vidéo locale est chargée (voir aussi `project?.videoUrl`, qui active la même entrée pour le
   *  média Kumolys — l'action ferme les deux sources actives, quelles qu'elles soient). */
  hasLocalVideo?: boolean;
  /** Fichier audio local choisi (menu Vidéo/Audio → Importer un fichier audio, Ajouté
   *  15/09/2026, sur demande, §10) — absent sur l'accueil. Mutuellement exclusif avec la vidéo
   *  locale (un seul média local à la fois, voir EditorPage.tsx : choisir l'un retire l'autre).
   *  `handle` : voir le commentaire équivalent sur `onLocalVideoFileSelected` ci-dessus. */
  onLocalAudioFileSelected?: (file: File, handle?: FileSystemFileHandle | null) => void;
  /** Retire le fichier audio local en cours — absent sur l'accueil. */
  onClearLocalAudio?: () => void;
  /** Utilisé par le menu Vidéo/Audio (Ajouté 15/09/2026) : active « Fermer la vidéo » quand un
   *  fichier audio local est chargé, au même titre que `hasLocalVideo` ci-dessus. */
  hasLocalAudio?: boolean;
  /** Qui a le projet ouvert en ce moment (§5.14, Ajouté 13/09/2026, sur demande) — absent sur
   *  l'accueil, où il n'y a pas de projet/socket. Affiché en avatars ronds, voir
   *  CollaboratorAvatars. */
  collaborators?: { socketId: string; author: string; avatar: string | null }[];
  /** Identifiant du socket courant (`useRealtimeProject().socket?.id`) — permet à
   *  CollaboratorAvatars de mettre en avant son propre avatar et, sans compte, de le rendre
   *  cliquable pour se renommer. */
  ownSocketId?: string;
  /** Propriétaire ou manager de CE projet (`useProjectRole`, §9 "Gestion des utilisateurs",
   *  Ajouté 13/09/2026, sur demande : "le lien Gérer l'accès et le partage... ne doit pas être
   *  visible par ceux qui ne sont pas manager") — absent/`false` masque cette entrée du menu
   *  Partage plutôt que de simplement la désactiver (ceux qui ne sont pas managers sont de
   *  simples éditeurs, il n'y a rien à leur y proposer). */
  isManager?: boolean;
  /** Page d'accueil (aucun projet ouvert) : n'affiche que les menus Affichage (avec son
   *  sous-menu Langue en premier) et Compte (À propos reste toujours visible) — les menus
   *  Fichier/Édition/Vidéo-Audio/Boîte à outils, les avatars et le menu Partage n'ont pas de
   *  sens tant qu'aucun projet n'est chargé (Modifié 14/09/2026, sur demande : Affichage est
   *  désormais affiché sur toutes les pages, y compris l'accueil, et Langue n'est plus un menu
   *  de premier niveau à part — voir la construction de `menus` plus bas). Vidéo/Audio reste
   *  volontairement absent ici (sur demande : « peu pertinent de l'avoir ailleurs qu'au sein
   *  d'un projet »). */
  minimal?: boolean;
  /** Masque le menu Compte (Ajouté 13/09/2026, sur demande) — utile quand la page affiche déjà
   *  un formulaire de connexion en pleine page (accueil sans accès anonyme, ou éditeur d'un
   *  projet réservé aux utilisateurs connectés) : le menu ferait doublon avec « Se connecter »
   *  déjà visible au centre de la page. Sans effet si un compte est déjà connecté (auquel cas
   *  ces deux vues ne s'affichent de toute façon jamais, voir HomePage/EditorPage). */
  showAccountMenu?: boolean;
  /** Kumolys : enregistre le fichier dans l'espace (Ctrl+S). */
  onSave?: () => void;
  /** Kumolys : fonctions qui passent encore par le serveur de Moetomo, masquées en attendant. */
  serverFeatures?: boolean;
}

const IMPORT_ACCEPT = '.ass,.ssa,.srt,.vtt,.xml,.ttml,.ttml2,.dfxp';
const LOCAL_VIDEO_ACCEPT = 'video/*';
const LOCAL_AUDIO_ACCEPT = 'audio/*';
// Fichier de keyframes façon Aegisub (§5.5/§10, Ajouté 15/09/2026) — voir lib/keyframesFile.ts.
// `.txt` en plus de la véritable extension `.kf.txt` (composée, non reconnue telle quelle par
// l'attribut `accept` d'un `<input type="file">`) pour ne pas empêcher la sélection d'un fichier
// nommé ainsi par certains gestionnaires de fichiers/systèmes qui n'en affichent que la dernière
// extension.
const KEYFRAMES_FILE_ACCEPT = '.txt,.kf.txt';

// Sous-menu imbriqué générique (ex. "Exporter ▸" dans Fichier, Regroupé 12/09/2026, voir
// §5.16 — les 5 formats d'export vivaient auparavant à plat dans le menu Fichier ; et désormais
// "Langue ▸" dans Affichage, Déplacé 14/09/2026, sur demande — anciennement un menu de premier
// niveau à part). Le sous-menu (flyout) est téléporté dans <body> et positionné en `fixed`,
// exactement comme le menu contextuel de la grille et le menu déroulant des acteurs (voir
// apps/web/src/lib/menuPosition.ts) : ouvert près du bord droit de la fenêtre, il resterait
// sinon partiellement caché, et un simple `position: absolute` imbriqué serait de toute façon
// rogné par tout ancêtre à `overflow: hidden` qui viendrait à apparaître plus tard. `flyoutRef`
// est partagé avec AppHeader pour que son gestionnaire de clic extérieur (fermeture du menu
// Fichier) sache exclure ce flyout, bien qu'il soit hors de `rootRef` une fois téléporté.
function MenuSubmenuItem({
  entry,
  onItemSelected,
  flyoutRef,
}: {
  entry: MenuSubmenuDef;
  onItemSelected: () => void;
  flyoutRef: MutableRefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos({ left: rect.right + 2, top: rect.top });
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !pos || !flyoutRef.current) return;
    const rect = flyoutRef.current.getBoundingClientRect();
    const clamped = clampMenuPosition(
      { left: pos.left, top: pos.top },
      { width: rect.width, height: rect.height },
    );
    flyoutRef.current.style.left = `${clamped.left}px`;
    flyoutRef.current.style.top = `${clamped.top}px`;
  }, [open, pos, flyoutRef]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ms-menu-dropdown__item"
        disabled={entry.disabled}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {entry.label} ▸
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={flyoutRef}
            className={`ms-menu-dropdown${entry.dropdownClassName ? ` ${entry.dropdownClassName}` : ''}`}
            style={{ position: 'fixed', left: pos.left, top: pos.top }}
          >
            {entry.submenu.map((item, i) =>
              item.heading ? (
                <div
                  key={`h:${i}:${item.label}`}
                  className="ms-menu-dropdown__heading"
                  role="presentation"
                >
                  {item.label}
                </div>
              ) : (
                <button
                  key={`${i}:${item.label}`}
                  type="button"
                  className="ms-menu-dropdown__item"
                  disabled={item.disabled}
                  onClick={() => {
                    item.onSelect();
                    setOpen(false);
                    onItemSelected();
                  }}
                >
                  {item.label}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// Barre d'en-tête façon Aegisub : icône (TODO : icône du logiciel à définir) +
// titre centré, puis une barre de menu (Fichier, Édition, Affichage, Boîte à outils,
// À propos). Les entrées "Édition" réutilisent les événements déjà câblés par
// les raccourcis clavier (voir useKeyboardShortcuts) pour rester cohérentes. Les
// entrées "Boîte à outils" (ex-"Scripts") agissent sur les lignes sélectionnées via
// des CustomEvent écoutés par EditorPage, qui a accès à la sélection courante.
//
// Traduction de l'interface (§5.17, Ajouté 14/09/2026, sur demande) : tous les libellés
// ci-dessous passent désormais par `t()` (apps/web/src/lib/i18n/) au lieu d'être écrits en dur
// en français — `languagePreference` (déjà suivi plus bas via `ms:language-changed`) fait déjà
// re-rendre ce composant au changement de langue, donc `t()` n'a pas besoin de son propre hook
// `useT()` ici (contrairement à un composant qui ne suivrait pas déjà la langue pour une autre
// raison).
export function AppHeader({
  projectName,
  project,
  onImportFile,
  onExport,
  onSetVideoUrl,
  onRenameProject,
  onLocalVideoFileSelected,
  onClearLocalVideo,
  hasLocalVideo,
  onLocalAudioFileSelected,
  onClearLocalAudio,
  hasLocalAudio,
  collaborators,
  ownSocketId,
  minimal,
  isManager,
  onSave,
  serverFeatures = true,
}: Props) {
  const { setTimeUnit, uiZoom, zoomIn, zoomOut, resetZoom } = useUiStore();
  const timeUnit = useUiStore(effectiveTimeUnit);
  const layoutSource = useUiStore((s) => s.editorLayoutSource);
  const layoutModified = useUiStore((s) => s.editorLayoutModified);
  const savedLayouts = useUiStore((s) => s.savedLayouts);
  const panelsLocked = useUiStore((s) => s.panelsLocked);
  const visiblePanels = useUiStore((s) => s.visiblePanels);
  const pgsOpen = usePgsStore((s) => s.session !== null);
  const { user } = useAuthStore();
  const env = useSubstationEnv();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  // Scripts Lua installés : relus à l'ouverture du menu et au retour dans la fenêtre (ils se
  // gèrent dans les réglages, une autre page).
  const scriptsState = useScriptsStore();
  useEffect(() => {
    const onFocus = () => void useScriptsStore.getState().refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  useEffect(() => {
    if (openMenu === t('menu.tools.label')) void useScriptsStore.getState().refresh();
  }, [openMenu]);
  const [cpsPresetsOpen, setCpsPresetsOpen] = useState(false);
  const [kumolysPickerOpen, setKumolysPickerOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  // « Paramètres IA » n'est plus dans la Boîte à outils : la fenêtre Traduction IA l'ouvre.
  useEffect(() => {
    const open = () => {
      const hostAi = substationHost().ai;
      if (hostAi) hostAi.openSettings();
      else setAiSettingsOpen(true);
    };
    document.addEventListener('ms:open-ai-settings', open);
    return () => document.removeEventListener('ms:open-ai-settings', open);
  }, []);
  // Préférence BRUTE (potentiellement SYSTEM_LANGUAGE_CODE), pas la langue déjà résolue — sert à
  // la coche du menu Langue ci-dessous (Modifié 14/09/2026, sur demande : détection automatique
  // de la langue système). Voir lib/language.ts pour la distinction préférence/langue effective.
  const [languagePreference, setLanguagePreferenceState] = useState(getLanguagePreference());
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localVideoInputRef = useRef<HTMLInputElement>(null);
  const localAudioInputRef = useRef<HTMLInputElement>(null);
  const keyframesFileInputRef = useRef<HTMLInputElement>(null);
  // Nœud DOM du flyout « Exporter »/« Langue » actuellement ouvert (téléporté dans <body>, voir
  // MenuSubmenuItem ci-dessus) — partagé pour que le clic extérieur ci-dessous ne ferme pas le
  // menu parent (Fichier, Affichage...) quand on clique dans ce flyout, alors qu'il est hors de
  // rootRef.
  const submenuFlyoutRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onLanguageChanged(e: Event) {
      const detail = (e as CustomEvent<{ code: string; preference?: string }>).detail;
      if (detail?.preference) setLanguagePreferenceState(detail.preference);
    }
    document.addEventListener('ms:language-changed', onLanguageChanged);
    return () => document.removeEventListener('ms:language-changed', onLanguageChanged);
  }, []);

  // Ferme la source vidéo active, quelle qu'elle soit (menu Vidéo/Audio → Fermer la vidéo,
  // Ajouté 14/09/2026, sur demande — réponse à la question de portée : « Ferme la source
  // active, quelle qu'elle soit »). Locale et Kumolys peuvent être actives en même temps ;
  // les deux sont fermées le cas échéant.
  function closeVideo() {
    if (hasLocalVideo) onClearLocalVideo?.();
    // Fichier audio local (Ajouté 15/09/2026, §10) : même principe que la vidéo locale
    // ci-dessus — « Fermer la vidéo » ferme la source active quelle qu'elle soit.
    if (hasLocalAudio) onClearLocalAudio?.();
    if (project?.videoUrl) onSetVideoUrl?.('');
  }

  function renameProject() {
    const next = window.prompt(t('appHeader.prompt.renameProject'), projectName ?? '');
    if (next !== null && next.trim() && onRenameProject) onRenameProject(next.trim());
  }

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (submenuFlyoutRef.current?.contains(target)) return;
      setOpenMenu(null);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  function triggerImport() {
    fileInputRef.current?.click();
  }

  // « Choisir la vidéo… » du message « Vidéo du projet introuvable » (VideoPreview) : vidéo de
  // l'ordinateur pour un fichier de l'ordinateur, sinon vidéo de Kumolys.
  useEffect(() => {
    const onChoose = () => {
      if (env.file.space === 'local') void triggerLocalVideoImport();
      else setKumolysPickerOpen(true);
    };
    document.addEventListener('ms:choose-project-video', onChoose);
    return () => document.removeEventListener('ms:choose-project-video', onChoose);
  });

  // Rechargement automatique (Ajouté 21/09/2026, sur demande : « mémoriser l'emplacement exact
  // de la vidéo [...] et la recharger automatiquement sur le lecteur ») : sur Chromium, on passe
  // désormais par le sélecteur NATIF de la File System Access API (`pickLocalMediaFile`) plutôt
  // que par le `<input type="file">` caché ci-dessous — seul moyen d'obtenir un
  // `FileSystemFileHandle` réutilisable à transmettre à EditorPage.tsx pour la mémorisation (voir
  // lib/localMediaFileHandle.ts). Repli sur l'`<input type="file">` classique (comportement
  // inchangé) si l'API est indisponible (Firefox, Safari) ; en cas d'annulation explicite du
  // sélecteur natif, on n'ouvre PAS l'input classique en second recours (l'utilisateur a choisi
  // de ne rien sélectionner, pas de le refaire dans un autre sélecteur).
  async function triggerLocalVideoImport() {
    const result = await pickLocalMediaFile('video');
    if (result === 'cancelled') return;
    if (result === 'unsupported') {
      localVideoInputRef.current?.click();
      return;
    }
    onLocalVideoFileSelected?.(result.file, result.handle);
  }

  function handleLocalVideoFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onLocalVideoFileSelected?.(file);
  }

  // Fichier audio local (Ajouté 15/09/2026, §10) : même principe que l'import vidéo local
  // ci-dessus (input caché déclenché par un clic programmatique, valeur réinitialisée pour
  // pouvoir resélectionner le même fichier deux fois de suite ; Complété 21/09/2026, même
  // rechargement automatique que la vidéo locale, voir le commentaire sur
  // `triggerLocalVideoImport` ci-dessus).
  async function triggerLocalAudioImport() {
    const result = await pickLocalMediaFile('audio');
    if (result === 'cancelled') return;
    if (result === 'unsupported') {
      localAudioInputRef.current?.click();
      return;
    }
    onLocalAudioFileSelected?.(result.file, result.handle);
  }

  function handleLocalAudioFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onLocalAudioFileSelected?.(file);
  }

  // Export/import des repères keyframes vers/depuis un fichier (§5.5/§10, Ajouté 15/09/2026, sur
  // demande) : l'état `keyframesMs` concerné vit dans WaveformTimeline (pas ici, ni dans
  // EditorPage) — ces deux actions suivent donc le même principe que les entrées Boîte à outils
  // plus bas, de simples CustomEvent écoutés directement par WaveformTimeline plutôt qu'un
  // callback prop dédié. L'export ne nécessite aucune lecture de fichier ici (juste un signal) ;
  // l'import lit le fichier choisi ICI (comme handleFileSelected plus haut, seul endroit du
  // composant à déjà savoir lire un fichier texte) puis transmet son contenu en detail —
  // WaveformTimeline se charge de le parser, le frame-rate du projet nécessaire à la conversion
  // frame/ms n'étant connu que là-bas.
  function exportKeyframes() {
    document.dispatchEvent(new CustomEvent('ms:export-keyframes'));
  }

  function triggerKeyframesImport() {
    keyframesFileInputRef.current?.click();
  }

  async function handleKeyframesFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const content = await file.text();
    document.dispatchEvent(new CustomEvent('ms:import-keyframes', { detail: { content } }));
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportFile) return;
    if (!window.confirm(t('appHeader.confirm.importReplace', { file: file.name }))) {
      return;
    }
    const text = await file.text();
    onImportFile(file.name, text);
  }

  function exportItem(format: SubtitleFormat, label: string): MenuItemDef {
    return { label, onSelect: () => onExport?.(format) };
  }

  const canExport = Boolean(project);

  // Sous-menu Langue, imbriqué dans Affichage en tout premier sous-menu (Déplacé 14/09/2026, sur
  // demande — « Langue sera le premier sous-menu de Affichage » ; auparavant un menu de premier
  // niveau à part) : toujours proposé (accueil comme éditeur, Affichage étant désormais affiché
  // partout, voir `viewMenu` et la construction de `menus` plus bas), affiche une coche devant
  // l'entrée active (comparée à `languagePreference`, la préférence BRUTE — pas la langue déjà
  // résolue, voir lib/language.ts). Toutes les langues listées sont intégralement traduites
  // (§5.17). Rétréci (taille réduite + défilement, voir `ms-menu-dropdown--scrollable-sub` dans
  // theme.css) par rapport à l'ancien menu Langue de premier niveau, sur demande (« on rétrécira
  // sa taille, il faudra défiler le sous-menu »).
  //
  // Entrée « Détecter la langue du système » épinglée en tête (Ajouté 14/09/2026, sur demande :
  // « avoir en premier dans le menu langue... et en faire le paramètre par défaut »), avec entre
  // parenthèses le nom natif de la langue système actuellement détectée (ex. « Français ») —
  // recalculé à chaque ouverture du menu plutôt que mémorisé, pour rester à jour si l'utilisateur
  // change la langue de son navigateur/OS entre deux visites. N'est PAS un élément de
  // SUPPORTED_LANGUAGES (pas de vrai dictionnaire de traduction associé) : coché quand
  // `languagePreference === SYSTEM_LANGUAGE_CODE`, sélectionner l'entrée appelle
  // `setLanguage(SYSTEM_LANGUAGE_CODE)` pour repasser en détection automatique.
  const detectedSystemLanguage = detectSystemLanguage();
  const detectedSystemLanguageLabel =
    SUPPORTED_LANGUAGES.find((lang) => lang.code === detectedSystemLanguage)?.label ??
    detectedSystemLanguage;
  const languageSubmenu: MenuSubmenuDef = {
    label: t('menu.language.label'),
    dropdownClassName: 'ms-menu-dropdown--scrollable-sub',
    submenu: [
      {
        label: `${languagePreference === SYSTEM_LANGUAGE_CODE ? '✓ ' : '   '}${t('menu.language.detectSystem', { language: detectedSystemLanguageLabel })}`,
        onSelect: () => setLanguage(SYSTEM_LANGUAGE_CODE),
      },
      ...SUPPORTED_LANGUAGES.map((lang) => ({
        label: `${lang.code === languagePreference ? '✓ ' : '   '}${lang.label}`,
        onSelect: () => setLanguage(lang.code),
      })),
    ],
  };

  // Menu Fichier : l'import vidéo locale en a été retiré (Retiré 14/09/2026, sur demande) — il
  // vit désormais dans le nouveau menu Vidéo/Audio ci-dessous, entre Affichage
  // et Boîte à outils.
  const fileMenu: MenuDef = {
    label: t('menu.file.label'),
    items: [
      // Kumolys : créer ou ouvrir un autre sous-titre de Fichiers (chacun dans sa fenêtre), ou
      // revenir à l'accueil de Substation. Le bureau affiche ces écrans par-dessus la fenêtre.
      ...(hostedInDesktop()
        ? [
            { label: t('menu.file.newSubtitle'), onSelect: () => askHost(SUBSTATION_HOST.newFile) },
            { label: t('menu.file.openSubtitle'), onSelect: () => askHost(SUBSTATION_HOST.open) },
            { label: t('menu.file.home'), onSelect: () => askHost(SUBSTATION_HOST.home) },
          ]
        : []),
      { label: t('menu.file.save'), onSelect: () => onSave?.(), disabled: !onSave },
      { label: t('menu.file.importSubtitles'), onSelect: triggerImport, disabled: !onImportFile },
      {
        label: t('menu.file.subtitleTracks'),
        onSelect: () => document.dispatchEvent(new CustomEvent(OPEN_TRACKS_EVENT)),
      },
      ...(substationHost().ocr
        ? [
            {
              label: t('menu.file.importOcr'),
              onSelect: () => document.dispatchEvent(new CustomEvent('ms:open-ocr')),
            },
          ]
        : []),
      // Renommer le projet, gestion des styles et en-tête du script reserves aux
      // proprietaires/managers de CE projet (Ajoute 14/09/2026, sur demande) — entierement
      // RETIRES du menu (pas seulement desactives) pour un simple editeur, meme principe que
      // "Gerer l'acces et le partage" plus bas (voir `isManager`, `useProjectRole`) : ce sont
      // des reglages globaux au projet, pas des actions d'edition de ligne courantes.
      ...(isManager
        ? [
            {
              label: t('menu.file.renameProject'),
              onSelect: renameProject,
              disabled: !onRenameProject,
            },
          ]
        : []),
      // Regroupés en sous-menu (Regroupé 12/09/2026, voir §5.16) : ces 5 formats
      // vivaient auparavant à plat dans le menu Fichier, entre Renommer le projet et
      // Changer mon nom d'auteur (retiré du menu Fichier depuis, voir plus bas).
      {
        label: t('menu.file.export'),
        disabled: !canExport,
        submenu: [
          exportItem('ass', 'ASS (.ass)'),
          exportItem('srt', 'SRT (.srt)'),
          exportItem('vtt', 'VTT (.vtt)'),
          exportItem('xml', 'XML — USF (.xml)'),
          exportItem('ttml2', 'TTML2 (.ttml2)'),
          // Texte brut (§5.2, Ajouté 30/09/2026, sur demande explicite : « exporter un fichier
          // txt avec seulement le texte de chaque ligne sous-titres ») : passe par exactement le
          // même circuit que les 5 formats ci-dessus (ExportOptionsModal pour le filtre de
          // catégories de lignes, puis `exportSubtitleFile`, voir `serializeTxt`) — aucune
          // logique dédiée nécessaire ici.
          exportItem('txt', 'TXT (.txt)'),
        ],
      },
      // "Changer mon nom d'auteur..." retiré d'ici (Retiré 13/09/2026, sur demande) —
      // redondant avec le clic sur son propre avatar (CollaboratorAvatars, voir plus bas
      // `onSelfClick={!user ? changeAuthor : undefined}`), seul moyen de renommage encore
      // pertinent : ne sert de toute façon plus à rien pour un compte connecté (`changeAuthor`
      // retourne immédiatement si `user` est défini, le renommage passant alors par "Gérer
      // les utilisateurs", voir le commentaire plus haut sur `author`) — l'entrée de menu ici
      // était donc soit redondante (sans compte), soit un bouton mort (avec compte).
      ...(isManager
        ? [
            {
              label: t('menu.file.scriptInfo'),
              onSelect: () => document.dispatchEvent(new CustomEvent('ms:open-script-info')),
            },
          ]
        : []),
      // Déplacé depuis Édition (Déplacé 12/09/2026, voir §5.9) : plus à sa place parmi
      // les actions d'édition de lignes, aux côtés de En-tête du script ci-dessus avec
      // qui il partage la même nature (réglages globaux du projet, pas des lignes).
      ...(isManager
        ? [
            {
              label: t('menu.file.styleManager'),
              onSelect: () => document.dispatchEvent(new CustomEvent('ms:open-style-manager')),
            },
          ]
        : []),
      // Collecter les polices (Kumolys 1.0.7, comme Aegisub) : vérifier les polices du script
      // et les rassembler (copie, archive .zip, section [Fonts], partage avec un groupe).
      {
        label: t('menu.file.collectFonts'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:collect-fonts')),
      },
      // Paramètres de l'application : reparti vers le menu Compte (Retiré d'ici 14/09/2026, sur
      // demande — « On va basculer Paramètres de l'application de Fichier à Compte pour qu'il
      // soit visible et accessible sur toutes les pages quand on est connecté en admin ») ; avait
      // fait le chemin inverse plus tôt le même jour (voir `accountMenu` plus bas pour l'entrée
      // actuelle et l'historique complet des deux déplacements).
    ],
  };

  const editMenu: MenuDef = {
    label: t('menu.edit.label'),
    items: [
      // Annuler en tête de menu (Réordonné 12/09/2026) : c'est l'action la plus
      // fréquente de ce menu, cohérent avec son raccourci Ctrl+Z largement connu.
      {
        label: t('menu.edit.undo'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:undo')),
      },
      // Rétablir juste sous Annuler (Ajouté 14/09/2026, sur demande) : rétablit la dernière
      // annulation, à la manière de Ctrl+Z (§5.15, voir useRealtimeProject.ts `redo`).
      {
        label: t('menu.edit.redo'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:redo')),
      },
      {
        label: t('menu.edit.addLine'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:insert-line')),
      },
      {
        label: t('menu.edit.selectAll'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:select-all-lines')),
      },
      {
        label: t('menu.edit.retime'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:open-retime')),
      },
      {
        label: t('menu.edit.find'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:open-find')),
      },
      {
        label: t('menu.edit.findReplace'),
        onSelect: () => document.dispatchEvent(new CustomEvent('ms:open-replace')),
      },
      // Réservé à l'administrateur global ; le serveur revérifie (`requireAdmin`). Déplacé de
      // la Boîte à outils (demande de Yukimi du 11/12/2026).
      ...(user?.isAdmin
        ? [
            menuHeading(t('menu.tools.section.admin')),
            {
              label: t('menu.tools.clearAllHistory'),
              onSelect: () => document.dispatchEvent(new CustomEvent('ms:clear-all-history')),
            },
          ]
        : []),
    ],
  };

  // Menu Affichage (Modifié 14/09/2026, sur demande) : contient désormais en tout premier
  // sous-menu le sous-menu Langue (Déplacé 14/09/2026, sur demande — « Langue sera le premier
  // sous-menu de Affichage »), suivi des réglages d'affichage déjà présents (unité de temps,
  // zoom). Affiché sur TOUTES les pages, y compris l'accueil (voir la construction de `menus`
  // plus bas) — ce n'était pas le cas avant ce changement, sur demande : « Ajouter le menu
  // Affichage sur l'accueil et les pages où il n'y était pas, on pourra aussi afficher les
  // paramètrage de zoom déjà dans ce menu sur toutes les pages ».
  // Dispositions et panneaux (Kumolys 1.1, maquettes validées le 07/12/2026) : voir
  // layout/EditorLayout.tsx. Raccourcis Alt+1 (Classique), Alt+2 (Calage), Alt+3 (Positionnement), Alt+4
  // (Relecture),
  // Alt+5 à Alt+9 pour les cinq premières dispositions personnelles.
  const check = (on: boolean) => (on ? '✓ ' : '   ');
  const gridHighlightPlaying = useUiStore((st) => st.gridHighlightPlaying);
  const gridFollowPlayback = useUiStore((st) => st.gridFollowPlayback);
  const presetKeys: Record<string, string> = {
    classique: '1',
    calage: '2',
    positionnement: '3',
    relecture: '4',
  };
  const layoutSubmenu: MenuSubmenuDef = {
    label: t('menu.view.layout'),
    submenu: [
      ...PRESET_IDS.map((id) => ({
        label: `${check(layoutSource === id)}${t(`layout.preset.${id}`)}${
          layoutSource === id && layoutModified ? ` ${t('layout.modifiedSuffix')}` : ''
        }\u2003\u2003Alt+${presetKeys[id]}`,
        onSelect: () => applyLayout(id),
      })),
      ...savedLayouts.map((l, i) => ({
        label: `${check(layoutSource === `user:${l.name}`)}${l.name}${
          layoutSource === `user:${l.name}` && layoutModified
            ? ` ${t('layout.modifiedSuffix')}`
            : ''
        }${i < 5 ? `\u2003\u2003Alt+${i + 5}` : ''}`,
        onSelect: () => applyLayout(`user:${l.name}`),
      })),
      {
        label: `   ${t('layout.saveCurrent')}`,
        onSelect: () => useUiStore.getState().setLayoutsModalOpen(true),
      },
      {
        label: `   ${t('layout.reset')}`,
        onSelect: resetLayout,
      },
      {
        label: `${check(panelsLocked)}${t('layout.lock')}`,
        onSelect: () => useUiStore.getState().setPanelsLocked(!panelsLocked),
      },
    ],
  };
  const panelsSubmenu: MenuSubmenuDef = {
    label: t('menu.view.panels'),
    // « Image d'origine (PGS) » : seulement pour un sous-titre lu depuis un PGS.
    submenu: PANEL_IDS.filter((id) => id !== 'pgs' || pgsOpen || visiblePanels.includes(id)).map(
      (id) => ({
        label: `${check(visiblePanels.includes(id))}${t(`layout.panel.${id}`)}`,
        onSelect: () => togglePanel(id),
      }),
    ),
  };

  const viewMenu: MenuDef = {
    label: t('menu.view.label'),
    items: [
      languageSubmenu,
      ...(!minimal
        ? [
            layoutSubmenu,
            panelsSubmenu,
            {
              label: `${check(visiblePanels.includes('ass'))}${t('menu.view.assPanel')}\u2003\u2003${displayCombo('Ctrl+Shift+A', keyLabels(t))}`,
              onSelect: () => togglePanel('ass'),
            },
            // Correcteur : déplacé de la Boîte à outils (demande de Yukimi du 11/12/2026).
            {
              label: `${check(visiblePanels.includes('grammar'))}${t('menu.tools.grammar')}\u2003\u2003${displayCombo('F7', keyLabels(t))}`,
              onSelect: () => togglePanel('grammar'),
            },
            {
              label: t('menu.view.shortcuts'),
              onSelect: () => useUiStore.getState().setShortcutsModalOpen(true),
            },
            // Liste des lignes pendant la lecture (maquettes captures/maquettes-surlignage-lecture).
            {
              label: `${check(gridHighlightPlaying)}${t('menu.view.highlightPlaying')}`,
              onSelect: () => useUiStore.getState().setGridHighlightPlaying(!gridHighlightPlaying),
            },
            {
              label: `${check(gridFollowPlayback)}${t('menu.view.followPlayback')}`,
              onSelect: () => useUiStore.getState().setGridFollowPlayback(!gridFollowPlayback),
            },
          ]
        : []),
      // Bascule temps/frame retirée de l'accueil et de la page de connexion (Retiré 14/09/2026,
      // sur demande — « Basculer en temps/frame ne doit pas apparaître dans le menu affichage à
      // l'accueil et au login ») : contrairement au zoom (réglage purement visuel de l'UI, utile
      // partout), cette bascule agit sur l'affichage des temps DANS LA GRILLE de sous-titres
      // (`timeUnit`), qui n'existe pas hors d'un projet ouvert — `minimal` couvre les deux cas
      // (accueil et connexion), voir `EditorPage.tsx`/`HomePage.tsx`.
      ...(!minimal
        ? [
            {
              label:
                timeUnit === 'time' ? t('menu.view.switchToFrames') : t('menu.view.switchToTime'),
              onSelect: () => setTimeUnit(timeUnit === 'time' ? 'frame' : 'time'),
            },
          ]
        : []),
      { label: t('menu.view.zoomIn', { percent: uiZoom }), onSelect: zoomIn },
      { label: t('menu.view.zoomOut', { percent: uiZoom }), onSelect: zoomOut },
      { label: t('menu.view.resetZoom'), onSelect: resetZoom },
      // Préréglages CPS, déplacés ici depuis le menu Compte (Déplacé 14/09/2026, sur demande)
      // — réservé aux administrateurs (`user.isAdmin`), comme avant ce déplacement ; retiré du
      // menu (pas seulement désactivé) pour tout autre utilisateur. Volontairement à part de
      // "Paramètres de l'application" (menu Fichier) : voir le commentaire déjà présent plus
      // bas sur ce choix (§9 "Compteur de caractères (CPS)").
      ...(user?.isAdmin
        ? [{ label: t('menu.view.cpsPresets'), onSelect: () => setCpsPresetsOpen(true) }]
        : []),
    ],
  };

  // Menu Vidéo/Audio (Créé 14/09/2026, sur demande, entre Affichage et Boîte à outils) :
  // regroupe ce qui concerne la source vidéo du panneau de prévisualisation, auparavant réparti
  // dans le menu Fichier (« Import vidéo locale » en sous-menu avec Charger/Retirer). L'import
  // par lien externe (lien direct, flux HLS .m3u8) a été retiré. « Import vidéo locale » est ici aplati (un seul clic déclenche le
  // choix de fichier, comme le faisait « Charger » dans l'ancien sous-menu) ; le retrait du
  // fichier local est désormais couvert par « Fermer la vidéo » ci-dessous, qui ferme la source
  // active quelle qu'elle soit. Volontairement absent des pages de connexion/accueil (`minimal`,
  // voir la construction de `menus` plus bas) — sur demande : « Vidéo/Audio ne sera pas visible
  // sur les pages de login et d'accueil (peu pertinent de l'avoir ailleurs qu'au sein d'un
  // projet) ».
  // Une source active (locale ou Kumolys, vidéo ou audio) active l'export/import de keyframes
  // et « Fermer la vidéo » ci-dessous (Ajouté 15/09/2026, §10) : ces deux nouvelles actions n'ont
  // de sens que si une waveform (donc potentiellement des repères keyframes) est effectivement
  // affichée dans WaveformTimeline.
  const hasAnyVideoSource =
    Boolean(hasLocalVideo) || Boolean(hasLocalAudio) || Boolean(project?.videoUrl);
  const videoMenu: MenuDef = {
    label: t('menu.video.label'),
    items: [
      {
        label: t('menu.video.importLocal'),
        onSelect: triggerLocalVideoImport,
        disabled: !onLocalVideoFileSelected,
      },
      // Import audio seul (Ajouté 15/09/2026, sur demande, §10) : entrée dédiée plutôt qu'une
      // détection automatique sur l'import vidéo existant (choix fait pour la clarté du menu —
      // l'utilisateur sait immédiatement, avant même d'ouvrir le sélecteur de fichier, qu'il
      // charge une source sans piste vidéo). Voir lib/localAudio.ts, EditorPage.tsx et
      // VideoPreview.tsx (mode `isAudioOnly`).
      {
        label: t('menu.video.importLocalAudio'),
        onSelect: triggerLocalAudioImport,
        disabled: !onLocalAudioFileSelected,
      },
      // Kumolys SubLime n'a pas d'instance : pas d'ouverture de vidéo depuis Kumolys.
      ...(SUBLIME
        ? []
        : [
            {
              label: t('menu.video.importKumolys'),
              onSelect: () => setKumolysPickerOpen(true),
              disabled: !onSetVideoUrl,
            },
          ]),
      { label: t('menu.video.close'), onSelect: closeVideo, disabled: !hasAnyVideoSource },
      {
        label: t('menu.video.subtitleTracks'),
        onSelect: () =>
          document.dispatchEvent(new CustomEvent(OPEN_TRACKS_EVENT, { detail: { current: true } })),
        disabled: !hasLocalVideo && !project?.videoUrl,
      },
      // Export/import de fichier de keyframes (§5.5/§10, Ajouté 15/09/2026, sur demande) —
      // DISTINCT de la détection automatique déjà existante (purement interne/indicative,
      // apps/server/src/routes/keyframes.ts et apps/web/src/lib/localKeyframes.ts) : ici, on
      // sérialise/charge les repères vers/depuis un vrai fichier (`.kf.txt`, format Aegisub), en
      // particulier pour les cas où la détection automatique échoue. Voir WaveformTimeline.tsx,
      // qui écoute ces deux CustomEvent (état `keyframesMs` propriétaire).
      {
        label: t('menu.video.exportKeyframes'),
        onSelect: exportKeyframes,
        disabled: !hasAnyVideoSource,
      },
      {
        label: t('menu.video.importKeyframes'),
        onSelect: triggerKeyframesImport,
        disabled: !hasAnyVideoSource,
      },
    ],
  };

  // Boîte à outils réorganisée en sections titrées (maquettes validées par Yukimi le 10/12/2026) :
  // plus de défilement ; « Réglages du correcteur » et « Paramètres IA » sortent du menu (roue du
  // panneau Correcteur, bouton Réglages de la fenêtre Traduction IA). Toutes les entrées portent
  // sur la sélection courante, sauf le tri chronologique et les chevauchements (tout le fichier).
  const tool = (key: StringKey, event: string): MenuItemDef => ({
    label: t(key),
    onSelect: () => document.dispatchEvent(new CustomEvent(event)),
  });
  const host = substationHost();
  // Menu Scripts : commandes des scripts Lua installés, rangées par groupe
  // (« Groupe/Commande »), puis « Répéter le dernier script » et « Gérer les scripts… ».
  const manageScripts = host.scripts
    ? host.scripts.openSettings
      ? () => host.scripts?.openSettings?.()
      : () => document.dispatchEvent(new CustomEvent('ms:open-scripts-manager'))
    : hostedInDesktop()
      ? () => askHost(SUBSTATION_HOST.scriptSettings)
      : null;
  const scriptItems: MenuItemDef[] = [];
  if (scriptsState.policy === 'nobody' && !host.scripts) {
    scriptItems.push({
      label: t('menu.tools.scripts.disabled'),
      onSelect: () => {},
      disabled: true,
    });
  } else {
    const groups = menuCommands(scriptsState);
    if (groups.length === 0)
      scriptItems.push({ label: t('menu.tools.scripts.none'), onSelect: () => {}, disabled: true });
    for (const g of groups) {
      if (g.group) scriptItems.push(menuHeading(g.group));
      for (const c of g.items)
        scriptItems.push({
          label: c.label,
          onSelect: () =>
            document.dispatchEvent(
              new CustomEvent('ms:run-script', {
                detail: { scriptId: c.scriptId, macro: c.macro, name: c.name },
              }),
            ),
        });
    }
  }
  scriptItems.push(menuHeading(''), {
    label: `${t('menu.tools.scripts.repeat')}\u2003\u2003${displayCombo('Ctrl+Alt+R', keyLabels(t))}`,
    onSelect: () => document.dispatchEvent(new CustomEvent('ms:repeat-last-script')),
    disabled: !scriptsState.lastRun,
  });
  if (manageScripts)
    scriptItems.push({ label: t('menu.tools.scripts.manage'), onSelect: manageScripts });
  // Menu Scripts, à côté de la Boîte à outils (demande de Yukimi du 11/12/2026).
  const scriptsMenu: MenuDef = {
    label: t('menu.tools.section.scripts'),
    items: scriptItems,
  };

  // Kumolys SubLime : les outils de texte, de temps et la syntaxe française viennent du pack
  // « Outils de base » (scripts Lua), affichés à la même place et sous les mêmes noms que dans
  // Substation quand le pack est installé et activé.
  const basePack = SUBLIME
    ? scriptsState.scripts.find(
        (s) =>
          s.enabled && s.meta.namespace === BASE_PACK_NAMESPACE && s.meta.compat !== 'incompatible',
      )
    : undefined;
  const packTool = (index: number): MenuItemDef | null => {
    const macro = basePack?.meta.macros.find((m) => m.index === index + 1);
    const cmd = BASE_PACK_COMMANDS[index];
    if (!basePack || !macro || !cmd) return null;
    return {
      label: t(cmd.key),
      onSelect: () =>
        document.dispatchEvent(
          new CustomEvent('ms:run-script', {
            detail: { scriptId: basePack.id, macro: macro.index, name: t(cmd.key) },
          }),
        ),
    };
  };
  const packSection = (section: 'text' | 'timing' | 'review') =>
    BASE_PACK_COMMANDS.map((c, i) => (c.section === section ? packTool(i) : null)).filter(
      (x): x is MenuItemDef => x !== null,
    );
  const textTools: MenuItemDef[] = SUBLIME
    ? packSection('text')
    : [
        // « Baguettisation » n'a de sens qu'en français ; les autres langues ont une description.
        tool('menu.tools.baguettisation', 'ms:tool-baguettisation'),
        tool('menu.tools.alignTopCenter', 'ms:tool-an8'),
        tool('menu.tools.italicizeLine', 'ms:tool-italicize'),
        tool('menu.tools.uppercase', 'ms:tool-uppercase'),
        tool('menu.tools.stripTags', 'ms:tool-strip-tags'),
        tool('menu.tools.stripHonorifics', 'ms:tool-strip-honorifics'),
      ];
  const timingTools: MenuItemDef[] = SUBLIME
    ? packSection('timing')
    : [
        tool('menu.tools.sortChronological', 'ms:tool-sort-chronological'),
        tool('menu.tools.flagBadDuration', 'ms:tool-flag-bad-duration'),
        // Chevauchements : sur tout le fichier, remplace la sélection par les lignes trouvées.
        tool('menu.tools.detectOverlaps', 'ms:tool-detect-overlaps'),
        // Voir enforceMinimumGap (packages/shared/src/gap.ts) ; sans effet sur les commentaires
        // et les acteurs « sign »/« title ».
        tool('menu.tools.enforceMinGap', 'ms:tool-enforce-min-gap'),
      ];
  const reviewTools: MenuItemDef[] = SUBLIME
    ? packSection('review')
    : [tool('menu.tools.frenchCorrections', 'ms:open-french-corrections')];
  const mediaTools: MenuItemDef[] = [
    // Whisper et OCR : seulement sur l'ordinateur (jamais dans le cloud, choix de Yukimi).
    ...(host.whisper ? [tool('menu.tools.whisper', 'ms:open-whisper')] : []),
    ...(host.ocr ? [tool('menu.tools.ocr', 'ms:open-ocr')] : []),
    ...(serverFeatures || host.ai ? [tool('menu.tools.aiTranslate', 'ms:open-ai-translate')] : []),
  ];
  // Boîte à outils (demande de Yukimi du 11/12/2026) : « Temps et enchaînement » en sous-menu ;
  // le Correcteur passe dans Affichage, la suppression de l'historique dans Édition, les scripts
  // dans leur propre menu.
  const toolsMenu: MenuDef = {
    label: t('menu.tools.label'),
    items: [
      ...(textTools.length > 0 ? [menuHeading(t('menu.tools.section.text')), ...textTools] : []),
      ...(timingTools.length > 0
        ? [{ label: t('menu.tools.section.timing'), submenu: timingTools } as MenuSubmenuDef]
        : []),
      ...(reviewTools.length > 0
        ? [menuHeading(t('menu.tools.section.review')), ...reviewTools]
        : []),
      ...(mediaTools.length > 0 ? [menuHeading(t('menu.tools.section.media')), ...mediaTools] : []),
    ],
  };

  // Sur l'accueil (aucun projet ouvert, minimal=true), Fichier/Édition/Vidéo-Audio/Boîte à
  // outils n'ont pas de sens : seul Affichage (avec son sous-menu Langue) est conservé (l'À
  // propos est celui du bureau Kumolys) — voir la construction de `menus` plus bas.
  const fullMenus: MenuDef[] = [
    fileMenu,
    editMenu,
    viewMenu,
    videoMenu,
    ...(toolsMenu.items.length > 0 ? [toolsMenu] : []),
    scriptsMenu,
  ];

  // Affichage (avec son sous-menu Langue en premier) est désormais affiché sur TOUTES les
  // pages, y compris l'accueil (Modifié 14/09/2026, sur demande — voir le commentaire sur
  // `viewMenu` plus haut) : c'est pourquoi il apparaît dans les DEUX branches ci-dessous,
  // contrairement à Fichier/Édition/Vidéo-Audio/Boîte à outils qui n'ont de sens qu'au sein
  // d'un projet ouvert.
  // Kumolys : ni menu Compte (le compte est celui du bureau) ni menu Partage (le partage se
  // gère dans Fichiers).
  const menus: MenuDef[] = minimal ? [viewMenu] : fullMenus;

  // Kumolys : sur le bureau à la souris, ces menus s'affichent dans la barre du haut du bureau
  // (façon macOS) et changent avec la fenêtre au premier plan ; la barre de Substation ne garde
  // alors que les avatars. Ailleurs (page seule, interface tactile), rien ne change.
  const hostItem = (item: MenuItemDef): HostMenuItem => {
    // Le sous-menu Langue marque l'option active par « ✓ » en tête de libellé.
    const checked = item.label.startsWith('✓ ');
    // Titre de section : entrée grisée précédée d'un trait (barre du bureau, menus natifs).
    if (item.heading) return { label: item.label, disabled: true, separator: true };
    return {
      label: item.label.replace(/^(✓ | {3})/, ''),
      onSelect: item.onSelect,
      ...(item.disabled ? { disabled: true } : {}),
      ...(checked ? { checked: true } : {}),
    };
  };
  // Titre vide = simple trait : la barre du bureau le rend par un séparateur sur l'entrée suivante.
  const hostEntries = (entries: MenuEntry[]): HostMenuItem[] => {
    const out: HostMenuItem[] = [];
    let pendingSeparator = false;
    for (const entry of entries) {
      if (!isSubmenuEntry(entry) && entry.heading && entry.label === '') {
        pendingSeparator = true;
        continue;
      }
      const mapped: HostMenuItem = isSubmenuEntry(entry)
        ? {
            label: entry.label,
            submenu: hostEntries(entry.submenu),
            ...(entry.disabled ? { disabled: true } : {}),
          }
        : hostItem(entry);
      out.push(pendingSeparator ? { ...mapped, separator: true } : mapped);
      pendingSeparator = false;
    }
    return out;
  };
  const hostMenus: AppMenu[] = menus.map((menu) => ({
    label: menu.label,
    items: hostEntries(menu.items),
  }));
  const inHostBar = useHostMenuBar(hostMenus);
  // Menus dans la barre du haut du bureau, qui affiche déjà « Kumolys Substation – fichier » :
  // plus d'en-tête dans l'éditeur. Les avatars des co-éditeurs passent dans la barre de la grille.
  const toolbarSlot = useToolbarSlot(inHostBar && !minimal);
  const avatars = !minimal && (
    <CollaboratorAvatars collaborators={collaborators ?? []} ownSocketId={ownSocketId} />
  );

  return (
    <div ref={rootRef} className={`ms-app-header${inHostBar ? ' ms-app-header--in-host-bar' : ''}`}>
      {inHostBar && toolbarSlot && avatars && createPortal(avatars, toolbarSlot)}
      <div className="ms-app-header__title">
        {/* Logo Himawari (Remplace l'emoji 🎬 générique, Ajouté 16/09/2026, sur demande —
            revenu sur la décision du même jour de le laisser hors de la barre d'en-tête, voir
            §6 pour l'historique complet de ce choix). */}
        <img className="ms-app-header__icon" src="/substation/logo.png" alt="" aria-hidden="true" />
        <span>Kumolys Substation{projectName ? ` — ${projectName}` : ''}</span>
      </div>
      <nav className="ms-menu-bar">
        {!inHostBar &&
          menus.map((menu) => (
            <div key={menu.label} className="ms-menu-bar__item">
              <button
                type="button"
                className="ms-menu-button"
                aria-expanded={openMenu === menu.label}
                onClick={() =>
                  setOpenMenu((current) => (current === menu.label ? null : menu.label))
                }
              >
                {menu.label}
              </button>
              {openMenu === menu.label && (
                <div
                  className={`ms-menu-dropdown${menu.dropdownClassName ? ` ${menu.dropdownClassName}` : ''}`}
                >
                  {menu.items.map((item) =>
                    isSubmenuEntry(item) ? (
                      <MenuSubmenuItem
                        key={item.label}
                        entry={item}
                        flyoutRef={submenuFlyoutRef}
                        onItemSelected={() => setOpenMenu(null)}
                      />
                    ) : item.heading ? (
                      <div
                        key={`h:${item.label}`}
                        className="ms-menu-dropdown__heading"
                        role="presentation"
                      >
                        {item.label}
                      </div>
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        className="ms-menu-dropdown__item"
                        disabled={item.disabled}
                        onClick={() => {
                          item.onSelect();
                          setOpenMenu(null);
                        }}
                      >
                        {item.label}
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          ))}
        {!inHostBar && avatars && <div className="ms-app-header__right">{avatars}</div>}
      </nav>
      <input
        ref={fileInputRef}
        type="file"
        accept={IMPORT_ACCEPT}
        style={{ display: 'none' }}
        onChange={handleFileSelected}
      />
      <input
        ref={localVideoInputRef}
        type="file"
        accept={LOCAL_VIDEO_ACCEPT}
        style={{ display: 'none' }}
        onChange={handleLocalVideoFileSelected}
      />
      <input
        ref={localAudioInputRef}
        type="file"
        accept={LOCAL_AUDIO_ACCEPT}
        style={{ display: 'none' }}
        onChange={handleLocalAudioFileSelected}
      />
      <input
        ref={keyframesFileInputRef}
        type="file"
        accept={KEYFRAMES_FILE_ACCEPT}
        style={{ display: 'none' }}
        onChange={handleKeyframesFileSelected}
      />
      <CpsPresetsModal open={cpsPresetsOpen} onClose={() => setCpsPresetsOpen(false)} />
      <AiSettingsModal open={aiSettingsOpen} onClose={() => setAiSettingsOpen(false)} />
      <KumolysMediaPicker
        open={kumolysPickerOpen}
        onClose={() => setKumolysPickerOpen(false)}
        onPick={(url, path) => onSetVideoUrl?.(url, path)}
      />
    </div>
  );
}
