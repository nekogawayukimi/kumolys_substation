import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { MutableRefObject, ReactNode, Ref } from 'react';
import { MediaPlayer, MediaProvider, isHLSProvider, isVideoProvider } from '@vidstack/react';
import type { MediaPlayerInstance, MediaProviderAdapter, AudioMimeType } from '@vidstack/react';
import Hls from 'hls.js';
import {
  guessMediaType,
  isAudioName,
  kumolysContentUrl,
  parseKumolysMedia,
} from '../../../waveform/media';
import JASSUB from 'jassub';
import type { SubtitleProject, FrameRate } from '@kumolys/subtitle-core';
import { formatAssTime, msToFrame, frameToMs } from '@kumolys/subtitle-core';
import { serializeAss } from '@kumolys/subtitle-formats';
import { stripAssTags } from '../../lib/assText';
import type { LocalVideoMimeType } from '../../lib/localVideo';
import type { LocalAudioMimeType } from '../../lib/localAudio';
import {
  CJK_FALLBACK_FONT_FAMILY,
  CJK_FALLBACK_FONT_URL,
  EMBEDDED_FONTS,
  PROPRIETARY_FONT_SUBSTITUTES,
} from '../../lib/embeddedFonts';
import { useT } from '../../lib/i18n';
import { activeFonts, isExcludedBuiltinUrl, useFontLibrary } from '../../../../../fonts/library';
import { substationHost } from '../../../hostServices';
import { localFontBytes, loadLocalFonts } from '../../../fonts/localFonts';
import { attachmentFonts, fontsSignature, libraryFontTable } from '../../lib/libraryFonts';
import { useLocalReadable, useReadableMedia } from '../../../readableMedia';
import { ReadableMediaNotice } from './ReadableMediaNotice';
import { PlayerBar } from './PlayerBar';
import type { PlaybackButtonsProps } from '../PlaybackButtons/PlaybackButtons';
import { clampMenuPosition } from '../../lib/menuPosition';
import { downloadBlob } from '../../lib/download';
import { useUiStore } from '../../state/uiStore';
import '@vidstack/react/player/styles/base.css';

interface Props {
  project: SubtitleProject | null;
  /** Calque posé sur l'image (outils du panneau ASS, Kumolys 1.1). */
  overlay?: ReactNode;
  /** Boutons de lecture de la barre du lecteur (Kumolys 1.1), câblés comme ceux de la forme d'onde. */
  transport?: PlaybackButtonsProps;
  /** Aperçu local temps réel du texte en cours de frappe dans LineEditor (Ajouté 16/09/2026,
   *  sur demande — voir useRealtimeProject.ts `livePreviewText`) : superposé au texte de la
   *  ligne concernée uniquement pour le rendu JASSUB (assContent) et le repli texte brut
   *  (activeLines) ci-dessous, sans jamais toucher `project` lui-même. */
  livePreviewText: { lineId: string; text: string } | null;
  playerRef: MutableRefObject<MediaPlayerInstance | null>;
  /** Notifie `useVideoPlayback.ts` (voir `onPlayerAttach` retourné par ce hook, câblé ici depuis
   *  EditorPage.tsx) à chaque montage OU démontage RÉEL de l'instance du lecteur Vidstack
   *  (Ajouté 21/09/2026, sur demande — corrige un bug où les boutons de lecture/pause et la
   *  barre espace devenaient inutilisables, parfois après un moment) : appelé par le ref-callback
   *  fusionné `attachPlayerRef` ci-dessous, plutôt que de laisser `useVideoPlayback.ts` deviner
   *  via une lecture directe de `playerRef.current` dans un tableau de dépendances d'effet — un
   *  ref n'étant pas une valeur réactive, cette lecture directe ne garantissait pas un
   *  réattachement fiable des écouteurs 'time-update'/'pause'/'ended' si le lecteur venait à se
   *  remonter en interne. Optionnel (composants de test/Storybook éventuels n'ayant pas besoin
   *  de ce mécanisme). */
  onPlayerAttach?: () => void;
  currentTimeMs: number;
  onSetVideoUrl: (url: string) => void;
  /** Fichier vidéo local en cours (choisi/retiré depuis le menu Fichier → Import vidéo locale,
   *  voir AppHeader/EditorPage), sous forme d'URL `blob:` déjà créée — VideoPreview n'en est plus
   *  propriétaire depuis le déplacement du sélecteur dans le menu (Déplacé 12/09/2026, §5.3). */
  localVideoUrl: string | null;
  localVideoType: LocalVideoMimeType | null;
  /** Le fichier lui-même (app pour ordinateur : FFmpeg de l'app en prépare une copie lisible si
   *  le lecteur ne le lit pas). */
  localVideoFile?: File | null;
  /** Fichier audio local en cours (menu Vidéo/Audio → Importer un fichier audio, Ajouté
   *  15/09/2026, sur demande, §10) — mutuellement exclusif avec `localVideoUrl` (voir
   *  EditorPage.tsx), prioritaire sur celui-ci s'ils étaient tous deux définis. Sans piste vidéo
   *  à afficher, le rendu ASS stylé (JASSUB) ne peut pas s'attacher à un <video> ; les
   *  sous-titres actifs sont affichés en texte brut par-dessus le lecteur audio à la place — voir
   *  `isAudioOnly` plus bas. */
  localAudioUrl: string | null;
  localAudioType: LocalAudioMimeType | null;
  /** Nom du dernier fichier local mémorisé pour CE projet (§9, Ajouté 21/09/2026, sur demande —
   *  voir lib/projectMemory.ts et EditorPage.tsx) : `null` tant qu'aucune mémoire n'existe, ou
   *  dès qu'elle a été rechargée/rejetée. Affiché uniquement dans l'état "aucun média" ci-dessous
   *  (voir `!hasMedia`) — un fichier local déjà actif ou un lien partagé déjà fonctionnel rendent
   *  cette proposition superflue. */
  rememberedLocalMediaName: string | null;
  onReloadLocalMedia: () => void;
  onDismissRememberedLocalMedia: () => void;
  /** Vidéo indiquée par la section projet du .ass, introuvable (voir useProjectRestore). */
  missingProjectVideo?: { path: string; searchedIn: string | null } | null;
  onDismissMissingProjectVideo?: () => void;
}

/** Ref imperative exposee par VideoPreview (Ajoute 14/09/2026, sur demande : "je veux que les
 * sous-titres s'affichent des qu'on selectionne une ligne sans pour autant lire le creneau") —
 * permet a EditorPage de forcer explicitement un re-rendu du sous-titrage stylise (JASSUB) juste
 * apres un seek programmatique (auto-placement a la selection), plutot que de compter uniquement
 * sur l'evenement natif "seeked" de l'element <video> (deja ecoute ci-dessous pour le meme rendu
 * manuel, mais dont le declenchement fiable dependait jusqu'ici entierement du navigateur/du
 * lecteur Vidstack). Les deux mecanismes coexistent sans conflit : le second appel a
 * manualRender, s'il a lieu, est simplement redondant. */
export interface VideoPreviewHandle {
  refreshSubtitleOverlay: () => void;
}

function isFileUrl(url: string): boolean {
  return /^file:\/\//i.test(url.trim());
}

// Capture d'écran de la vidéo (§5.3, Ajouté 15/09/2026, sur demande : « La fonctionnalité de
// capture d'écran de la vidéo (selon la résolution réelle de celle-ci et pas son
// redimensionnement), en faisant un clic-droit sur la vidéo arrêtée... »). Livré d'abord sans
// les sous-titres (voir le menu contextuel plus bas et son commentaire) : la version "avec
// sous-titres" nécessite de trancher au préalable entre patcher jassub ou écrire un second rendu
// ASS indépendant (JASSUB rend dans un canvas dont il a transféré le contrôle au Worker via
// `transferControlToOffscreen`, ce qui interdit toute lecture ultérieure de ce canvas depuis le
// thread principal) — question posée à l'utilisateur, pas encore tranchée à ce stade.
//
// Nom de fichier proposé pour "Enregistrer l'image" : nom du projet (même normalisation que les
// exports/keyframes, voir WaveformTimeline.tsx) + position courante au format Aegisub (déjà
// utilisé partout ailleurs dans l'éditeur, voir formatAssTime), les ':'/'.' remplacés par des
// '-' pour rester un nom de fichier valide sous Windows.
function buildScreenshotFilename(projectName: string | undefined, currentTimeMs: number): string {
  const safeName = (projectName || 'capture').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'capture';
  const timecode = formatAssTime(Math.max(0, currentTimeMs)).replace(/[:.]/g, '-');
  return `${safeName}_${timecode}.png`;
}

// Distingue le cas "canvas tainted" (lien vidéo distant chargé sans en-têtes CORS appropriés,
// voir plus bas) d'une autre erreur, pour afficher un message dédié plutôt qu'un message
// générique dans ce cas précis.
function isCanvasSecurityError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'SecurityError';
}

// Cadre du lecteur toujours en 16:9 (Décidé 12/09/2026), quel que soit le ratio natif de la
// vidéo chargée (object-fit: contain, déjà appliqué par Vidstack, letterboxe/pillarboxe le
// contenu vidéo lui-même à l'intérieur de ce cadre si besoin). Vidstack impose ce même ratio par
// défaut via CSS (`aspect-ratio: 16/9` sur le lecteur, propagé en `height: auto` sur la balise
// <video> interne), mais calculé UNIQUEMENT à partir de la largeur disponible — indépendamment
// de la hauteur réelle du panneau, ce qui faisait déborder le lecteur en réduisant le panneau en
// hauteur (bug corrigé une première fois, puis ce comportement precisé : la largeur du lecteur
// doit au contraire pouvoir être plus petite que le panneau, tant que la hauteur le impose).
// D'où ce calcul en JS via ResizeObserver plutôt qu'en pur CSS : on mesure les dimensions
// réellement disponibles dans le panneau, puis on calcule la plus grande taille en 16:9 qui y
// tient entièrement (ni la largeur ni la hauteur ne dépassent le panneau) — même algorithme que
// `object-fit: contain`, mais appliqué au cadre du lecteur lui-même plutôt qu'à la vidéo interne.
const PLAYER_ASPECT_RATIO = 16 / 9;

// Frame-rate de repli si le projet n'est pas encore chargé (même valeur par défaut que côté
// serveur, voir apps/server/src/routes/projects.ts) — ne sert que le temps du tout premier rendu.
const DEFAULT_FRAME_RATE: FrameRate = { numerator: 24000, denominator: 1001 };

// Document ASS minimal valide, utilisé comme contenu initial de JASSUB le temps très bref où
// une vidéo devient prête avant que les données du projet (scriptInfo/styles/lignes) ne soient
// elles-mêmes disponibles — remplacé par le vrai contenu dès que possible (voir l'effet de
// synchronisation plus bas). Un contenu vide déclencherait sinon une erreur de parsing côté
// libass plutôt qu'un simple « rien à afficher ».
const EMPTY_ASS_DOCUMENT =
  '[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name\n\n[Events]\nFormat: Text\n';

// Polices embarquées pour le rendu ASS stylé (JASSUB, §5.3/§5.10) : table partagée avec
// apps/web/src/lib/baguettisation.ts, voir apps/web/src/lib/embeddedFonts.ts (Extrait de ce
// fichier le 14/09/2026 pour cette raison — le contenu de la table et sa documentation n'ont pas
// changé, seul son emplacement).

// Résout la table de polices à donner à JASSUB (`availableFonts`) : les polices embarquées
// ci-dessus, PLUS — pour chaque police propriétaire substituable — le substitut libre
// correspondant, mais SEULEMENT si une interrogation ponctuelle des polices installées sur la
// machine (Local Font Access API, https://caniuse.com/mdn-api_window_querylocalfonts) ne trouve
// pas la police exacte : sur la machine de l'utilisateur, Arial/Times New Roman/Verdana sont le
// plus souvent déjà installées (polices système courantes), auquel cas on préfère laisser
// JASSUB les trouver lui-même (`queryFonts: 'local'`, voir plus bas) plutôt que d'imposer notre
// substitut — celui-ci ne sert que de repli si la police n'est pas trouvée (ou si l'interrogation
// échoue/n'est pas prise en charge par le navigateur : Chrome/Edge uniquement pour l'instant,
// voir le lien ci-dessus — dans ce cas on enregistre tous les substituts par prudence, comme
// c'était déjà le cas pour l'ancien réglage `queryFonts: false`). Note : contrairement à
// `queryFonts: 'localandremote'`, aucune requête réseau externe n'est faite (pas de dépendance
// à l'API Google Fonts, cohérent avec le choix déjà documenté ailleurs pour ce logiciel
// auto-hébergé, voir §9 « Hébergement vidéo »).
//
// Kumolys Fonts (1.0.7) : `library` (polices de la bibliothèque, déjà dans l'ordre mes
// polices > groupes > instance > fournies) passe AVANT tout le reste. Les polices jointes au
// script ([Fonts]) sont chargées d'emblée (option `fonts`) et gagnent donc sur tout. Les
// polices de l'ordinateur ne viennent qu'ensuite (`queryFonts: 'local'`).
const WEIGHT_WORD = / (thin|extralight|light|regular|medium|semibold|bold|extrabold|black)$/;

async function resolveAvailableFonts(
  library: Record<string, string> = {},
): Promise<Record<string, string>> {
  const availableFonts: Record<string, string> = { ...EMBEDDED_FONTS };
  const withLibrary = () => {
    Object.assign(availableFonts, library);
    // Polices fournies absentes de cet hôte (Kozuka dans l'app pour ordinateur) : cherchées
    // ensuite sur l'ordinateur plutôt que de rater leur téléchargement.
    for (const [key, url] of Object.entries(availableFonts))
      if (isExcludedBuiltinUrl(url)) delete availableFonts[key];
    return availableFonts;
  };
  const queryLocalFonts = (
    window as unknown as { queryLocalFonts?: () => Promise<Array<{ family: string }>> }
  ).queryLocalFonts;
  if (typeof queryLocalFonts !== 'function') {
    Object.assign(availableFonts, PROPRIETARY_FONT_SUBSTITUTES);
    return withLibrary();
  }
  try {
    const localFonts = await queryLocalFonts();
    const installedFamilies = new Set(localFonts.map((f) => f.family.trim().toLowerCase()));
    for (const [key, url] of Object.entries(PROPRIETARY_FONT_SUBSTITUTES)) {
      const family = key.replace(/ bold$/, '');
      if (!installedFamilies.has(family)) {
        availableFonts[key] = url;
      }
    }
  } catch (err) {
    // Permission refusée par l'utilisateur, ou invite non déclenchable dans ce contexte (pas
    // d'interaction utilisateur récente) : on enregistre tous les substituts par prudence,
    // plutôt que de laisser ces polices sans aucun repli.
    console.warn(
      '[VideoPreview] Interrogation des polices locales indisponible, repli sur les substituts libres :',
      err,
    );
    Object.assign(availableFonts, PROPRIETARY_FONT_SUBSTITUTES);
  }
  return withLibrary();
}

// Lecteur vidéo (§5.3) : basé sur Vidstack (`@vidstack/react`) — source externe uniquement (lien
// direct ou flux HLS .m3u8), pas d'upload serveur (voir docs/CAHIER_DES_CHARGES.md §9
// "Hébergement vidéo"). Vidstack détecte automatiquement le type de flux à partir de l'URL et
// choisit le lecteur natif ou `hls.js` en conséquence. `hls.js` est ici installé en dépendance
// locale du projet et fourni explicitement à Vidstack via `onProviderChange` (voir
// `handleProviderChange` ci-dessous) plutôt que de laisser Vidstack le charger dynamiquement
// depuis un CDN public à l'exécution dans le navigateur des utilisateurs — évite une dépendance
// réseau externe non maîtrisée pour un logiciel auto-hébergé.
// **Fichier vidéo local (Ajouté 12/09/2026, choix/retrait déplacés dans le menu Fichier le même
// jour)** : les navigateurs refusent systématiquement de charger un chemin `file://` depuis une
// page web (message « Not allowed to load local resource »), donc un tel lien saisi via le menu
// Fichier → Import vidéo distante ne fonctionnera jamais. Le menu Fichier → Import vidéo locale
// propose à la place de choisir un fichier depuis l'appareil (URL `blob:`, valable uniquement dans cet
// onglet/navigateur — le fichier n'est ni envoyé au serveur ni synchronisé aux autres
// collaborateurs, contrairement au lien externe du projet, qui lui est partagé). Chaque
// collaborateur souhaitant utiliser un fichier local doit donc charger sa propre copie. L'état
// (URL blob + type MIME, voir apps/web/src/lib/localVideo.ts) vit dans EditorPage, qui pilote à
// la fois ce menu, VideoPreview (lecture) et WaveformTimeline (waveform générée côté client).
// La surimpression des sous-titres est rendue fidèlement (styles ASS : police, couleurs,
// position, tags...) via **JASSUB** (`jassub`, wrapper JS/WASM de libass, successeur maintenu
// de JavascriptSubtitlesOctopus — Implémenté 13/09/2026, §5.3/§5.10) plutôt qu'en texte brut.
// JASSUB s'attache directement à l'élément <video> natif de Vidstack (récupéré via
// `isVideoProvider(provider).video` dans `handleProviderChange`) et insère lui-même un
// <canvas> juste après ce <video>, qu'il maintient synchronisé avec la lecture (image par
// image via `requestVideoFrameCallback`) sans intervention de notre part. Le contenu ASS
// complet (en-tête + styles + lignes) est régénéré via `serializeAss` (déjà utilisé pour
// l'export §5.2) à chaque changement du projet et poussé au moteur via
// `renderer.setTrack(...)`, plutôt que de recréer l'instance à chaque modification — recréer
// réinitialiserait inutilement tout le moteur WASM. En cas d'échec d'initialisation ou de
// mise à jour (WASM/Worker indisponible...), repli automatique sur l'ancien texte brut
// (tags ASS retirés) plutôt que de n'afficher aucun sous-titre — voir `assRenderFailed`.
// **Polices (Ajouté 13/09/2026, sur demande)** : Kozuka Gothic Pr6N H (police par défaut des
// styles du projet) et Roboto sont embarquées directement (voir EMBEDDED_FONTS et
// `apps/web/public/fonts/`). Pour Arial/Verdana/Times New Roman (polices propriétaires,
// impossible à redistribuer nous-mêmes), JASSUB interroge d'abord les polices installées sur la
// machine (`queryFonts: 'local'`, sans requête réseau externe contrairement à
// `'localandremote'`) et ne se rabat sur un substitut libre métriquement compatible
// (Liberation Sans/Serif) que si la police exacte est introuvable — voir
// `resolveAvailableFonts`. Comic Sans MS et Trebuchet MS n'ont pas de substitut connu : simple
// interrogation locale, repli sur la police par défaut de JASSUB (Liberation Sans) sinon.
// **Approximation assumée restante** : au-delà de ces polices, toute autre police de style non
// couverte ci-dessus et absente de la machine de l'utilisateur retombe aussi sur Liberation
// Sans — pas pixel-parfait pour des polices non-latines/spécifiques non listées, comme pour la
// mesure de texte de la Baguettisation (§5.16).
function VideoPreviewImpl(
  {
    project,
    overlay,
    transport,
    livePreviewText,
    playerRef,
    onPlayerAttach,
    currentTimeMs,
    onSetVideoUrl,
    localVideoUrl,
    localVideoType,
    localVideoFile = null,
    localAudioUrl,
    localAudioType,
    rememberedLocalMediaName,
    onReloadLocalMedia,
    onDismissRememberedLocalMedia,
    missingProjectVideo = null,
    onDismissMissingProjectVideo,
  }: Props,
  forwardedRef: Ref<VideoPreviewHandle>,
) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Dernier "forceRender" enregistre par l'effet JASSUB ci-dessous (rendu manuel forcant une
  // relecture immediate de la position/du contenu ASS courants) — expose via useImperativeHandle
  // plus bas pour que refreshSubtitleOverlay() puisse l'appeler depuis l'exterieur (voir
  // VideoPreviewHandle). null tant que JASSUB n'est pas encore initialise, ou apres sa
  // destruction : refreshSubtitleOverlay() ne fait alors simplement rien (pas d'erreur), le
  // rendu normal (natif "seeked", ready...) prend le relais des que possible.
  const latestForceRenderRef = useRef<(() => void) | null>(null);
  useImperativeHandle(
    forwardedRef,
    () => ({
      refreshSubtitleOverlay: () => {
        latestForceRenderRef.current?.();
      },
    }),
    [],
  );
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  // Élément <video> natif réel de Vidstack, récupéré via handleProviderChange ci-dessous —
  // nécessaire pour y attacher JASSUB (rendu ASS stylé, voir le commentaire au-dessus du
  // composant). jassubRef porte l'instance elle-même (pas un state : pas besoin de re-rendu
  // React à sa création/destruction, uniquement un point d'accès stable pour les deux effets
  // ci-dessous).
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const jassubRef = useRef<JASSUB | null>(null);
  // Polices de Kumolys Fonts et polices jointes au script : le rendu est reconstruit quand
  // elles changent (JASSUB ne permet pas de remplacer sa table de polices après coup).
  const { data: fontLibraryData } = useFontLibrary();
  const libraryFonts = useMemo(() => activeFonts(fontLibraryData), [fontLibraryData]);
  const fontsKey = fontLibraryData ? fontsSignature(libraryFonts, project?.fonts) : null;
  const renderFontsRef = useRef({
    table: {},
    attached: [] as Uint8Array[],
  });
  renderFontsRef.current = useMemo(
    () => {
      const src = substationHost().fonts?.sources() ?? {
        attached: true,
        cloud: true,
        builtin: true,
      };
      return {
        table: libraryFontTable(
          libraryFonts.filter((f) => (f.source === 'builtin' ? src.builtin : src.cloud)),
        ),
        attached: src.attached ? attachmentFonts(project?.fonts) : [],
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fontsKey],
  );
  const [assRenderFailed, setAssRenderFailed] = useState(false);
  // Kumolys : une vidéo choisie dans Fichiers est lue directement (même origine, par morceaux).
  const kumolysMedia = parseKumolysMedia(project?.videoUrl);
  const sharedVideoUrl = kumolysMedia
    ? kumolysContentUrl(kumolysMedia.id)
    : (project?.videoUrl ?? '');
  // Capture d'écran (§5.3, Ajouté 15/09/2026) : position du menu contextuel (clic droit sur la
  // vidéo à l'arrêt uniquement, voir plus bas) — même principe que le menu contextuel de la
  // grille (SubtitleGrid.tsx), y compris le recalage via clampMenuPosition pour ne jamais
  // déborder de la fenêtre.
  const [screenshotMenu, setScreenshotMenu] = useState<{ x: number; y: number } | null>(null);
  const screenshotMenuRef = useRef<HTMLDivElement>(null);
  // Lecture/pause réelle de l'élément <video> natif, suivie séparément de l'effet JASSUB
  // ci-dessous (qui écoute déjà "pause" mais pour une tout autre raison, voir son commentaire) :
  // sert uniquement à n'autoriser le clic-droit "capture d'écran" que sur la vidéo arrêtée
  // (demande explicite de l'utilisateur), pas à déclencher le moindre rendu.
  const [isVideoPaused, setIsVideoPaused] = useState(true);
  const showToast = useUiStore((s) => s.showToast);

  // Mesure le panneau disponible (poignée de redimensionnement en hauteur dans EditorPage,
  // fenêtre redimensionnée...) pour calculer la taille du cadre 16:9 du lecteur, voir
  // PLAYER_ASPECT_RATIO ci-dessus.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setContainerSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const playerSize = useMemo(() => {
    if (!containerSize) return null;
    const { width, height } = containerSize;
    if (width <= 0 || height <= 0) return null;
    let w = width;
    let h = w / PLAYER_ASPECT_RATIO;
    if (h > height) {
      h = height;
      w = h * PLAYER_ASPECT_RATIO;
    }
    return { width: Math.floor(w), height: Math.floor(h) };
  }, [containerSize]);

  const sharedIsFileUrl = isFileUrl(sharedVideoUrl);
  // Le fichier local choisi via le menu Vidéo/Audio a priorité (il n'a de sens que dans ce
  // navigateur) ; sinon on retombe sur le lien externe partagé du projet — sauf s'il s'agit d'un
  // chemin `file://`, qu'aucun navigateur ne charge depuis une page web (voir message d'erreur
  // ci-dessous). Pour un fichier local, le type MIME est fourni explicitement (voir
  // guessLocalVideoType/guessLocalAudioType) ; pour le lien partagé, une simple chaîne suffit —
  // Vidstack déduit le type depuis son extension.
  // Audio local (Ajouté 15/09/2026, §10) : mutuellement exclusif avec la vidéo locale (voir
  // EditorPage.tsx), donc prioritaire par construction ici plutôt que par un choix arbitraire —
  // au plus l'un des deux est jamais défini en pratique. Vidstack determine tout seul, à partir
  // du type MIME `audio/*` fourni, qu'il faut utiliser un provider <audio> plutôt que <video>
  // (voir isVideoProvider dans handleProviderChange plus bas, qui rend alors simplement `null` —
  // aucun élément vidéo auquel attacher JASSUB, voir `isAudioOnly`).
  const isAudioOnly =
    Boolean(localAudioUrl) ||
    (!localVideoUrl && Boolean(kumolysMedia) && isAudioName(kumolysMedia?.name ?? ''));
  const hasMedia =
    Boolean(localAudioUrl) ||
    Boolean(localVideoUrl) ||
    (Boolean(sharedVideoUrl) && !sharedIsFileUrl);
  // `as AudioMimeType` (Ajouté 15/09/2026) : le type Vidstack `AudioMimeType` officiel est plus
  // étroit que `LocalAudioMimeType` (ex. il ne connaît ni `audio/wav` ni `audio/mp4`/`audio/aac`,
  // pourtant bien lus nativement par tout navigateur via l'élément <audio>) — la valeur RÉELLE
  // transmise au lecteur reste correcte à l'exécution (les types TypeScript n'existent plus une
  // fois compilés), seule cette assertion est nécessaire pour satisfaire le typage de Vidstack.
  // Vidéo que ce navigateur ne lit pas (HEVC 10 bits, son AC-3…) : copie lisible préparée par
  // le serveur pour une vidéo de Kumolys, message pour un fichier de l'appareil.
  const cloudReadable = useReadableMedia(
    localAudioUrl || localVideoUrl ? null : (kumolysMedia?.id ?? null),
    isAudioOnly,
    localAudioUrl ? null : (localVideoUrl ?? null),
  );
  // App pour ordinateur : fichier de l'appareil passé par FFmpeg de l'app.
  const localReadable = useLocalReadable(localAudioUrl || !localVideoUrl ? null : localVideoFile);
  const { media: readable, failed: readableFailed } = localReadable.active
    ? localReadable
    : cloudReadable;
  const copySrc = readable.kind === 'copy' ? readable.src : null;
  const mediaSrc = localAudioUrl
    ? { src: localAudioUrl, type: (localAudioType ?? 'audio/mpeg') as AudioMimeType }
    : localVideoUrl
      ? copySrc && localReadable.active
        ? { src: copySrc, type: 'video/mp4' as const }
        : { src: localVideoUrl, type: localVideoType ?? 'video/mp4' }
      : copySrc
        ? { src: copySrc, type: 'video/mp4' as const }
        : kumolysMedia
          ? {
              src: sharedVideoUrl,
              type: guessMediaType(kumolysMedia.name) as AudioMimeType,
            }
          : sharedVideoUrl;
  const videoKey =
    localAudioUrl ??
    (localVideoUrl && localReadable.active ? (copySrc ?? localVideoUrl) : localVideoUrl) ??
    copySrc ??
    sharedVideoUrl;
  const showPlayer = readable.kind === 'direct' || readable.kind === 'copy';
  const mediaName = localVideoUrl ? null : kumolysMedia?.name;

  // Lignes effectives pour l'affichage ci-dessous (JASSUB + repli texte brut) : identiques à
  // project.lines, SAUF pour la ligne actuellement en cours de frappe dans LineEditor (voir
  // livePreviewText ci-dessus), dont le texte affiché est remplacé par son texte en cours de
  // saisie — avant tout commit réel (blur/Entrée) — pour un rendu temps réel (Ajouté
  // 16/09/2026, sur demande). N'affecte jamais `project` lui-même.
  const effectiveLines = useMemo(() => {
    if (!project) return [];
    if (!livePreviewText) return project.lines;
    return project.lines.map((l) =>
      l.id === livePreviewText.lineId ? { ...l, text: livePreviewText.text } : l,
    );
  }, [project, livePreviewText]);

  // Ne sert plus qu'au repli en texte brut en cas d'échec du rendu JASSUB (voir plus bas) —
  // le rendu normal passe désormais par le contenu ASS complet (assContent ci-dessous).
  const activeLines = useMemo(() => {
    return effectiveLines.filter(
      (l) => !l.isComment && l.startMs <= currentTimeMs && l.endMs >= currentTimeMs,
    );
  }, [effectiveLines, currentTimeMs]);

  // Document ASS complet (en-tête + styles + toutes les lignes, y compris celles en commentaire
  // — libass les ignore nativement au rendu, comme Aegisub, exactement la sémantique voulue
  // pour `isComment`) régénéré à chaque changement du projet (ou de l'aperçu temps réel
  // ci-dessus), pour alimenter JASSUB (voir plus bas). Réutilise `serializeAss`, déjà utilisé
  // pour l'export ASS complet (§5.2).
  const assContent = useMemo(() => {
    if (!project) return null;
    return serializeAss({
      scriptInfo: project.scriptInfo,
      styles: project.styles,
      lines: effectiveLines,
    });
  }, [project, effectiveLines]);

  // L'original ne se lit pas (codec inconnu du navigateur, image absente) : copie lisible.
  useEffect(() => {
    if (!videoEl || isAudioOnly) return;
    const onError = () => readableFailed();
    const onMeta = () => {
      if (videoEl.videoWidth === 0) readableFailed();
    };
    videoEl.addEventListener('error', onError);
    videoEl.addEventListener('loadedmetadata', onMeta);
    return () => {
      videoEl.removeEventListener('error', onError);
      videoEl.removeEventListener('loadedmetadata', onMeta);
    };
  }, [videoEl, isAudioOnly, readableFailed]);

  const handleProviderChange = useCallback((provider: MediaProviderAdapter | null) => {
    if (isHLSProvider(provider)) {
      provider.library = Hls;
    }
    // Récupère le véritable élément <video> du DOM (Vidstack l'expose sur tout provider basé
    // vidéo — natif, HLS, DASH...) pour y attacher JASSUB ci-dessous. `null` quand il n'y a
    // (plus) de provider vidéo (voir le nettoyage de l'effet de création de JASSUB plus bas).
    setVideoEl(isVideoProvider(provider) ? provider.video : null);
  }, []);

  // Crée/détruit l'instance JASSUB (rendu ASS stylé, voir le commentaire au-dessus du
  // composant) au fil des changements d'élément vidéo — un changement de source vidéo
  // (`key={videoKey}` sur <MediaPlayer>, plus bas) remonte entièrement le lecteur, donc un
  // nouvel élément <video> et un nouveau provider à chaque fois. Ne dépend QUE de `videoEl` :
  // le contenu ASS initial est celui du moment (capturé dans la fermeture), les mises à jour
  // ultérieures du contenu passent par l'effet suivant (`renderer.setTrack`), pas par une
  // recréation complète de cette instance — recréer réinitialiserait inutilement tout le
  // moteur WASM à chaque frappe dans le texte d'une ligne.
  useEffect(() => {
    // La bibliothèque arrive vite (ou les polices fournies seules si le serveur ne répond pas) :
    // on l'attend pour ne créer le rendu qu'une fois.
    if (!videoEl || fontsKey === null) return;
    setAssRenderFailed(false);
    const renderFonts = renderFontsRef.current;
    let cancelled = false;
    let instance: JASSUB | null = null;
    let readyWatchdog: ReturnType<typeof setTimeout> | null = null;
    let forceRender: (() => void) | null = null;

    // Construction asynchrone (Ajouté 13/09/2026) : attend d'abord `resolveAvailableFonts()`
    // (interrogation ponctuelle des polices locales pour Arial/Verdana/Times New Roman, voir le
    // commentaire au-dessus du composant) avant de créer l'instance avec la bonne table de
    // polices dès le départ — JASSUB n'expose aucun moyen de mettre à jour `availableFonts`
    // après coup. `cancelled` (revérifié juste après l'attente, et à nouveau juste après la
    // construction) couvre le cas où l'effet est nettoyé pendant cette attente.
    void (async () => {
      const hostFonts = substationHost().fonts;
      let table = renderFonts.table;
      if (hostFonts?.preferLocal()) {
        // « Préférer celle de l'ordinateur » : une famille installée sort de la table.
        const local = new Set((await loadLocalFonts()).map((f) => f.family.toLowerCase()));
        table = Object.fromEntries(
          Object.entries(table).filter(([key]) => !local.has(key.replace(WEIGHT_WORD, ''))),
        );
      }
      const availableFonts = await resolveAvailableFonts(table);
      if (cancelled) return;
      let created: JASSUB;
      try {
        // queryFonts: 'local' (Décidé 13/09/2026, remplace l'ancien `false`) : interroge les
        // polices installées sur la machine pour les polices propriétaires non embarquées —
        // voir le commentaire au-dessus du composant. Pas de requête réseau externe (à la
        // différence de 'localandremote').
        created = new JASSUB({
          video: videoEl,
          subContent: assContent ?? EMPTY_ASS_DOCUMENT,
          availableFonts,
          // Police de repli japonaise (Ajouté 05/10/2026, sur demande) : chargée d'emblée ET
          // déclarée police par défaut — libass ne cherche un glyphe manquant (kana/kanji absents
          // de la police du style) que dans la police par défaut (vérifié par un rendu réel :
          // avec `fonts` seul, « failed to find any fallback with glyph » et le texte japonais
          // restait invisible). Conséquence assumée : une police de style introuvable retombe
          // désormais sur Noto Sans CJK JP plutôt que Liberation Sans (JASSUB n'ajoute plus sa
          // police par défaut quand `defaultFont` est fourni). Voir `CJK_FALLBACK_FONT_URL`
          // (embeddedFonts.ts).
          fonts: [CJK_FALLBACK_FONT_URL, ...renderFonts.attached],
          defaultFont: CJK_FALLBACK_FONT_FAMILY,
          queryFonts: 'local',
        });
      } catch (err) {
        console.error(
          '[VideoPreview] Rendu ASS stylé (JASSUB) indisponible, repli sur le texte brut :',
          err,
        );
        setAssRenderFailed(true);
        return;
      }
      if (cancelled) {
        created.destroy().catch(() => {});
        return;
      }
      instance = created;
      jassubRef.current = instance;
      // App pour ordinateur : les polices de l'ordinateur viennent de l'app (le navigateur
      // intégré n'y donne pas accès), après celles du script et de Kumolys.
      if (hostFonts)
        (
          created as unknown as {
            _getLocalFont: (font: string, weight?: string) => Promise<Uint8Array | undefined>;
          }
        )._getLocalFont = (font, weight) => localFontBytes(font, weight);

      // Diagnostic (13/09/2026, complément) : expose l'instance et écoute directement les
      // évènements du Worker interne (`_worker`, champ TypeScript "privé" mais accessible tel
      // quel à l'exécution — pas d'API publique équivalente dans JASSUB). `onerror` capture une
      // exception non interceptée survenant dans le SCRIPT du worker lui-même (pas forcément
      // visible dans la console principale selon le contexte sélectionné, voir aussi le panneau
      // Issues déjà vérifié) ; `messageerror` capture un message reçu mais impossible à
      // désérialiser (structuredClone). `window.__jassubDebug` permet d'inspecter l'instance
      // directement depuis la console (ex. `__jassubDebug._worker`, `__jassubDebug.renderer`).
      const debugWorker = (created as unknown as { _worker?: Worker })._worker;
      if (debugWorker) {
        debugWorker.addEventListener('error', (event) => {
          console.error(
            '[VideoPreview] JASSUB : erreur dans le Worker interne :',
            event.message,
            event,
          );
        });
        debugWorker.addEventListener('messageerror', (event) => {
          console.error('[VideoPreview] JASSUB : messageerror sur le Worker interne :', event);
        });
      } else {
        console.warn(
          "[VideoPreview] JASSUB : impossible d'accéder à l'instance interne du Worker (_worker) pour le diagnostic.",
        );
      }
      (window as unknown as { __jassubDebug?: JASSUB }).__jassubDebug = created;

      // Diagnostic (13/09/2026) : filet de sécurité si `instance.ready` (initialisation du
      // Worker/WASM) ne se résout jamais (cas observé par le passé : canvas inséré mais jamais
      // dimensionné, aucune erreur, aucun repli) — journalise explicitement l'issue et bascule
      // sur le texte brut si `ready` ne s'est toujours pas résolu après 6 s.
      console.log('[VideoPreview] JASSUB : instance créée, en attente de ready…');
      let readySettled = false;
      readyWatchdog = setTimeout(() => {
        if (cancelled || readySettled) return;
        console.warn(
          "[VideoPreview] JASSUB : « ready » ne s'est toujours pas résolu après 6 s (Worker/WASM probablement bloqué) — repli sur le texte brut.",
        );
        setAssRenderFailed(true);
      }, 6000);

      // Force un premier rendu dès que possible (Corrigé 13/09/2026 : le rendu stylé ne
      // s'affichait jamais tant que la vidéo restait en pause). En interne, JASSUB ne dessine
      // quoi que ce soit qu'en réponse à `requestVideoFrameCallback` (voir son code source,
      // `dist/jassub.js`) — un évènement qui ne se déclenche que lorsqu'une NOUVELLE image est
      // présentée par le décodeur vidéo. Or juste après le chargement d'une vidéo, le tout
      // premier appel à ce callback (celui que JASSUB enregistre lui-même dans `setVideo`)
      // arrive APRÈS que le navigateur a déjà affiché sa première image : tant que rien ne
      // relance une vraie nouvelle image (lecture, ou parfois un seek), aucun rendu n'a jamais
      // lieu — le canvas de JASSUB reste correctement dimensionné/positionné (ResizeObserver
      // interne) mais totalement vierge. D'où l'appel explicite à `instance.manualRender(...)`
      // (API publique de JASSUB, celle-là même utilisée en interne par ce callback) avec les
      // infos de l'image courante, dès que la vidéo connaît ses dimensions (`readyState >= 1`,
      // sinon on attend l'évènement `loadedmetadata`).
      const renderNow = () => {
        if (cancelled || videoEl.readyState < 1) return;
        created
          .manualRender(
            {
              mediaTime: videoEl.currentTime,
              width: videoEl.videoWidth,
              height: videoEl.videoHeight,
              expectedDisplayTime: performance.now(),
            },
            true,
          )
          .catch(() => {
            // Rendu manuel de secours seulement : un échec ici ne remet pas en cause
            // l'initialisation de JASSUB elle-même (déjà surveillée via `instance.ready`
            // ci-dessous) ni le rendu suivant (lecture, prochain seek...).
          });
      };
      // Sous-titre qui disparaissait au bout d'une demi-seconde après la sélection d'une ligne
      // (Kumolys 1.0.8 / Substation 1.1.3) : l'image demandée arrive un peu après le « seeked »
      // (vidéo du cloud surtout), et JASSUB redessine alors tout seul avec l'heure de CETTE image
      // (requestVideoFrameCallback), souvent un peu avant le début de la ligne — le sous-titre
      // s'effaçait. Vidéo en pause : on redessine juste après cette image, à la position
      // demandée, ce qui l'emporte sur le rendu automatique de JASSUB (appelé avant le nôtre).
      forceRender = () => {
        renderNow();
        if (cancelled || !videoEl.paused) return;
        if (typeof videoEl.requestVideoFrameCallback === 'function')
          videoEl.requestVideoFrameCallback(() => renderNow());
      };
      // Exposé pour refreshSubtitleOverlay() (voir VideoPreviewHandle, Ajouté 14/09/2026) — même
      // fonction que celle utilisée ci-dessous pour "seeked"/"loadedmetadata".
      latestForceRenderRef.current = forceRender;
      created.ready
        .then(() => {
          readySettled = true;
          if (readyWatchdog) clearTimeout(readyWatchdog);
          console.log(
            '[VideoPreview] JASSUB : ready résolu, renderer disponible =',
            Boolean(created.renderer),
          );
          if (cancelled) return;
          if (videoEl.readyState >= 1) {
            forceRender?.();
          } else {
            videoEl.addEventListener('loadedmetadata', forceRender as () => void, { once: true });
          }
        })
        .catch((err) => {
          readySettled = true;
          if (readyWatchdog) clearTimeout(readyWatchdog);
          if (cancelled) return;
          console.error(
            '[VideoPreview] Rendu ASS stylé (JASSUB) indisponible, repli sur le texte brut :',
            err,
          );
          setAssRenderFailed(true);
        });

      // Même cause qu'au-dessus : tant que la vidéo est en pause, un déplacement programmatique
      // de `currentTime` (pas-à-pas image par image, §5.4/§5.15, ou clic dans la waveform) ne
      // déclenche pas forcément non plus de nouvelle image côté `requestVideoFrameCallback`
      // selon les navigateurs — un rendu manuel explicite sur chaque `seeked` garantit que le
      // sous-titre stylé affiché reste à jour même hors lecture, plutôt que de rester figé sur
      // la toute première image.
      videoEl.addEventListener('seeked', forceRender);
      // Idem sur l'evenement natif "pause" (Ajoute 14/09/2026, sur demande : sous-titre visible
      // tres brievement puis disparaissant apres une selection de ligne pendant qu'une lecture
      // etait en cours) : une fois la video reellement/definitivement mise en pause, plus aucun
      // rendu automatique interne de JASSUB (requestVideoFrameCallback) ne peut plus se
      // redeclencher derriere nous avec une position differente - ce dernier rendu forme donc un
      // filet de securite qui gagne systematiquement la course contre un rendu automatique
      // intermediaire eventuel survenu pendant la fenetre ou la pause n'avait pas encore
      // reellement pris effet (voir EditorPage.tsx, effet d'auto-placement a la selection).
      videoEl.addEventListener('pause', forceRender);
    })();

    return () => {
      cancelled = true;
      if (readyWatchdog) clearTimeout(readyWatchdog);
      if (forceRender) {
        videoEl.removeEventListener('loadedmetadata', forceRender);
        videoEl.removeEventListener('seeked', forceRender);
        videoEl.removeEventListener('pause', forceRender);
      }
      latestForceRenderRef.current = null;
      jassubRef.current = null;
      instance?.destroy().catch(() => {
        // Instance déjà détruite/jamais prête : sans conséquence, rien à nettoyer de plus.
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoEl, fontsKey]);

  // Pousse le contenu ASS à jour dans l'instance JASSUB existante (sans la recréer, voir
  // l'effet ci-dessus) à chaque changement du projet — texte, timing, style, acteur...
  useEffect(() => {
    const instance = jassubRef.current;
    if (!instance || assContent === null) return;
    let cancelled = false;
    instance.ready
      .then(() => {
        if (cancelled) return undefined;
        return instance.renderer.setTrack(assContent);
      })
      .then(() => {
        // Même raison que le rendu manuel forcé de l'effet précédent (voir son commentaire) :
        // sans nouvelle image côté vidéo (cas d'une modification de texte/timing pendant que la
        // vidéo est en pause, le cas le plus courant en édition), JASSUB ne redessinerait
        // jamais le contenu qu'on vient de lui pousser.
        if (cancelled || !videoEl || videoEl.readyState < 1) return undefined;
        return instance
          .manualRender(
            {
              mediaTime: videoEl.currentTime,
              width: videoEl.videoWidth,
              height: videoEl.videoHeight,
              expectedDisplayTime: performance.now(),
            },
            true,
          )
          .catch(() => {
            // Rendu manuel de secours seulement, voir plus haut.
          });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('[VideoPreview] Échec de la mise à jour des sous-titres stylés :', err);
        setAssRenderFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [assContent, videoEl]);

  // Suivi lecture/pause pour la capture d'écran ci-dessous (Ajouté 15/09/2026) — effet dédié et
  // volontairement indépendant de celui de JASSUB plus haut (qui écoute déjà "pause" pour une
  // tout autre raison), pour ne pas alourdir sa logique de nettoyage déjà complexe.
  useEffect(() => {
    if (!videoEl) {
      setIsVideoPaused(true);
      return;
    }
    setIsVideoPaused(videoEl.paused);
    const onPlay = () => setIsVideoPaused(false);
    const onPause = () => setIsVideoPaused(true);
    videoEl.addEventListener('play', onPlay);
    videoEl.addEventListener('pause', onPause);
    return () => {
      videoEl.removeEventListener('play', onPlay);
      videoEl.removeEventListener('pause', onPause);
    };
  }, [videoEl]);

  // Ferme le menu contextuel de capture d'écran au clic extérieur ou à Échap — même mécanisme
  // que le menu contextuel de la grille (SubtitleGrid.tsx).
  useEffect(() => {
    if (!screenshotMenu) return;
    function onPointerDown(e: MouseEvent) {
      if (screenshotMenuRef.current && !screenshotMenuRef.current.contains(e.target as Node)) {
        setScreenshotMenu(null);
      }
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setScreenshotMenu(null);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [screenshotMenu]);

  // Recalage dans la fenêtre, une fois la taille réelle du menu connue (voir clampMenuPosition
  // et son usage identique dans SubtitleGrid.tsx).
  useLayoutEffect(() => {
    if (!screenshotMenu || !screenshotMenuRef.current) return;
    const rect = screenshotMenuRef.current.getBoundingClientRect();
    const { left, top } = clampMenuPosition(
      { left: screenshotMenu.x, top: screenshotMenu.y },
      { width: rect.width, height: rect.height },
    );
    screenshotMenuRef.current.style.left = `${left}px`;
    screenshotMenuRef.current.style.top = `${top}px`;
  }, [screenshotMenu]);

  // Capture la frame courante à la résolution RÉELLE de la vidéo (videoWidth/videoHeight, deux
  // propriétés natives qui reflètent toujours les dimensions natives du flux décodé, jamais
  // celles — redimensionnées — du lecteur à l'écran, cf. demande explicite : « selon la
  // résolution réelle de celle-ci et pas son redimensionnement »), sans les sous-titres stylés
  // de JASSUB (voir le commentaire au-dessus de buildScreenshotFilename) — d'où `drawImage`
  // directement depuis l'élément <video> natif, qui ne capture donc que l'image vidéo elle-même.
  const captureNativeFrameBlob = useCallback((): Promise<Blob> => {
    return new Promise<Blob>((resolve, reject) => {
      if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
        reject(new Error('Aucune image video disponible a capturer.'));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = videoEl.videoWidth;
      canvas.height = videoEl.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Contexte 2D indisponible.'));
        return;
      }
      try {
        // Lien externe (§9) chargé sans en-têtes CORS appropriés : le canvas devient "tainted"
        // (origine non homogène), et toBlob ci-dessous lève alors un SecurityError — voir
        // isCanvasSecurityError, utilisé par les deux gestionnaires ci-dessous pour distinguer ce
        // cas précis d'une autre erreur et afficher un message dédié.
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('La generation du fichier image a echoue.'));
        }, 'image/png');
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Capture echouee.'));
      }
    });
  }, [videoEl]);

  const handleCopyScreenshot = useCallback(async () => {
    setScreenshotMenu(null);
    try {
      const blob = await captureNativeFrameBlob();
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('Presse-papiers indisponible dans ce navigateur.');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast(t('videoPreview.screenshot.copySuccess'));
    } catch (err) {
      console.error("[VideoPreview] Capture d'ecran (copie) echouee :", err);
      showToast(
        isCanvasSecurityError(err)
          ? t('videoPreview.screenshot.error.tainted')
          : t('videoPreview.screenshot.error.generic'),
      );
    }
  }, [captureNativeFrameBlob, showToast, t]);

  const handleSaveScreenshot = useCallback(async () => {
    setScreenshotMenu(null);
    try {
      const blob = await captureNativeFrameBlob();
      downloadBlob(buildScreenshotFilename(project?.name, currentTimeMs), blob);
      showToast(t('videoPreview.screenshot.saveSuccess'));
    } catch (err) {
      console.error("[VideoPreview] Capture d'ecran (enregistrement) echouee :", err);
      showToast(
        isCanvasSecurityError(err)
          ? t('videoPreview.screenshot.error.tainted')
          : t('videoPreview.screenshot.error.generic'),
      );
    }
  }, [captureNativeFrameBlob, showToast, t, project?.name, currentTimeMs]);

  const frameRate = project?.frameRate ?? DEFAULT_FRAME_RATE;

  // Flèches Gauche/Droite : pas à pas d'UNE frame (et non plus un saut de 10s, comportement par
  // défaut de Vidstack), façon Aegisub — actif uniquement quand le lecteur a le focus (voir
  // keyTarget: 'player' par défaut, non modifié). Reculer/avancer en continu tant que la touche
  // reste enfoncée fonctionne « gratuitement » : le navigateur répète nativement l'évènement
  // `keydown` (avec `repeat: true`) pendant l'appui prolongé, donc chaque répétition avance/recule
  // d'une frame supplémentaire sans code de répétition dédié (Implémenté 12/09/2026, §5.4/§5.15).
  const stepFrame = useCallback(
    (direction: 1 | -1) => {
      const player = playerRef.current;
      if (!player) return;
      const currentFrame = msToFrame(player.currentTime * 1000, frameRate);
      const nextMs = frameToMs(currentFrame + direction, frameRate);
      player.currentTime = Math.max(0, nextMs / 1000);
    },
    [playerRef, frameRate],
  );

  // ← et → passent désormais par les raccourcis de l'éditeur (Kumolys 1.1, personnalisables) :
  // ils marchent quel que soit le panneau, plus seulement quand le lecteur a le focus.
  useEffect(() => {
    const onStep = (e: Event) => {
      const delta = (e as CustomEvent<{ delta: number }>).detail?.delta;
      if (delta === 1 || delta === -1) stepFrame(delta);
    };
    document.addEventListener('ms:frame-step', onStep);
    return () => document.removeEventListener('ms:frame-step', onStep);
  }, [stepFrame]);

  // Ref-callback fusionné (Ajouté 21/09/2026, voir le commentaire sur `onPlayerAttach` dans les
  // Props ci-dessus) : conserve `playerRef.current` exactement comme l'aurait fait React avec
  // `ref={playerRef}` directement (aucune des lectures existantes de `.current` ailleurs dans ce
  // fichier — captures d'écran, stepFrame... — n'a besoin de changer), tout en notifiant en plus
  // `useVideoPlayback.ts` à chaque montage/démontage réel du lecteur. React appelle un
  // ref-callback avec `null` au démontage PUIS avec la nouvelle instance au montage suivant à
  // chaque fois que l'élément `<MediaPlayer>` est recréé (notamment via son `key={videoKey}` plus
  // bas) — donc `onPlayerAttach` est invoqué à chaque fois, y compris quand `instance` vaut
  // `null`, pour permettre à `useVideoPlayback.ts` de nettoyer ses écouteurs sur l'ancienne
  // instance de façon fiable.
  // Compteur de lecteurs montés : remonte PlayerBar pour qu'elle s'abonne au nouveau lecteur.
  const [playerGeneration, setPlayerGeneration] = useState(0);
  const attachPlayerRef = useCallback(
    (instance: MediaPlayerInstance | null) => {
      playerRef.current = instance;
      if (instance) setPlayerGeneration((g) => g + 1);
      onPlayerAttach?.();
    },
    [playerRef, onPlayerAttach],
  );

  return (
    <div style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div
        ref={containerRef}
        style={{
          flex: 1,
          minHeight: 0,
          background: '#000',
          display: 'grid',
          placeItems: 'center',
          color: 'var(--ms-text-muted)',
          fontSize: 12,
          padding: 8,
          textAlign: 'center',
          position: 'relative',
        }}
      >
        {hasMedia && !showPlayer && (
          <ReadableMediaNotice
            state={readable}
            name={mediaName ?? localVideoFile?.name ?? null}
            onCancel={localReadable.active ? localReadable.cancel : undefined}
            onRetry={localReadable.active ? localReadable.retry : undefined}
          />
        )}
        {hasMedia && showPlayer && (
          <div
            style={{
              position: 'relative',
              width: playerSize ? playerSize.width : '100%',
              height: playerSize ? playerSize.height : '100%',
            }}
            onContextMenu={(e) => {
              // Capture d'écran (§5.3, Ajouté 15/09/2026) : uniquement sur la vidéo à l'arrêt,
              // demande explicite de l'utilisateur — sinon on laisse le menu contextuel natif du
              // navigateur s'afficher normalement (comportement inchangé pendant la lecture).
              if (isAudioOnly || !videoEl || !isVideoPaused) return;
              e.preventDefault();
              setScreenshotMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            <MediaPlayer
              key={videoKey}
              ref={attachPlayerRef}
              src={mediaSrc}
              crossOrigin
              playsInline
              style={{ width: '100%', height: '100%' }}
              onProviderChange={handleProviderChange}
              keyDisabled
            >
              <MediaProvider />
              {/* googleCastButton/settingsMenu/fullscreenButton retirés (Décidé 12/09/2026) :
                  pas de Google Cast pertinent pour ce logiciel auto-hébergé, pas de réglages
                  qualité/vitesse à exposer pour l'instant, et le plein écran n'a pas sa place
                  dans ce panneau redimensionnable au sein de l'éditeur (§5.3).
                  playButton retiré (Décidé 12/09/2026) : la lecture passe par les boutons de la
                  barre de contrôles de l'éditeur (Lire le créneau / Lecture continue / Pause,
                  voir TransportControls) plutôt que par celui du lecteur.
                  Kumolys 1.1 : la barre de commandes de Vidstack est remplacée par PlayerBar,
                  sous la vidéo (boutons de lecture, temps, numéro d'image, progression, volume).
                  pipButton retiré (Corrigé 13/09/2026, sur demande) : le picture-in-picture
                  n'a pas sa place dans ce panneau déjà intégré et redimensionnable au sein
                  de l'éditeur.
                  noGestures (Ajouté 15/09/2026, sur demande : « Le clic sur la vidéo ne doit
                  pas permettre de la lancer/mettre en pause : seulement via les boutons de
                  l'application créneau, continue et pause ») : désactive les gestes intégrés
                  par défaut de Vidstack sur la zone vidéo elle-même (clic simple = bascule
                  lecture/pause, double-clic = plein écran ou avance/recul de 10s) — la lecture
                  ne passe plus QUE par TransportControls (§5.4), cohérent avec playButton déjà
                  retiré ci-dessus pour la même raison. */}
            </MediaPlayer>
            {/* Repli en texte brut : soit parce que le rendu ASS stylé (JASSUB, voir le
                commentaire au-dessus du composant) a échoué à s'initialiser ou à se mettre à
                jour (Ajouté 13/09/2026), soit — cas ajouté 15/09/2026, §10 — parce qu'il n'y a
                purement et simplement AUCUNE piste vidéo à ce moment (`isAudioOnly`, import
                audio seul) : sans <video>, `handleProviderChange` ne récupère jamais d'élément
                sur lequel attacher JASSUB (isVideoProvider rend `null` pour un provider audio),
                donc `videoEl` reste `null` et l'effet de création de JASSUB ne se déclenche
                jamais — `assRenderFailed` resterait alors bloqué à `false` sans cet ajout, et
                aucun sous-titre ne s'afficherait jamais en mode audio seul. Décision prise ici
                (voir §10 du cahier des charges, laissée ouverte lors du cadrage) : superposer le
                texte brut sur un fond neutre plutôt que de masquer entièrement les sous-titres
                en mode audio — sinon JASSUB affiche déjà les sous-titres stylés via son propre
                <canvas>, inséré juste après le <video> ci-dessus (pas de rendu ici en
                fonctionnement normal avec une vidéo, pour ne pas superposer deux affichages). */}
            {!isAudioOnly && overlay}
            {(assRenderFailed || isAudioOnly) && (
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 28,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  pointerEvents: 'none',
                }}
              >
                {activeLines.map((line) => (
                  <span
                    key={line.id}
                    style={{
                      background: 'rgba(0,0,0,0.65)',
                      color: '#fff',
                      padding: '2px 10px',
                      borderRadius: 3,
                      whiteSpace: 'pre-line',
                      fontSize: 15,
                    }}
                  >
                    {stripAssTags(line.text)}
                  </span>
                ))}
              </div>
            )}
            {screenshotMenu && (
              <div
                ref={screenshotMenuRef}
                className="ms-context-menu"
                style={{ left: screenshotMenu.x, top: screenshotMenu.y }}
              >
                <button
                  type="button"
                  className="ms-menu-dropdown__item"
                  onClick={handleCopyScreenshot}
                >
                  {t('videoPreview.screenshot.contextMenu.copyWithoutSubtitles')}
                </button>
                <button
                  type="button"
                  className="ms-menu-dropdown__item"
                  onClick={handleSaveScreenshot}
                >
                  {t('videoPreview.screenshot.contextMenu.saveWithoutSubtitles')}
                </button>
              </div>
            )}
          </div>
        )}
        {!hasMedia && missingProjectVideo && (
          <div className="ms-project-missing" role="alert">
            <div className="ms-project-missing__icon" aria-hidden="true">
              ⚠
            </div>
            <b>{t('projectVideo.missingTitle')}</b>
            <span>{t('projectVideo.fileSays')}</span>
            <code>{missingProjectVideo.path}</code>
            {missingProjectVideo.searchedIn && (
              <small>{t('projectVideo.searchedIn', { dir: missingProjectVideo.searchedIn })}</small>
            )}
            <div className="ms-project-missing__actions">
              <button
                type="button"
                className="ms-project-missing__choose"
                onClick={() => document.dispatchEvent(new CustomEvent('ms:choose-project-video'))}
              >
                {t('projectVideo.choose')}
              </button>
              <button type="button" onClick={onDismissMissingProjectVideo}>
                {t('projectVideo.continue')}
              </button>
            </div>
          </div>
        )}
        {!hasMedia && !missingProjectVideo && (
          <div style={{ display: 'grid', gap: 8, width: '100%', maxWidth: 320 }}>
            {sharedIsFileUrl && (
              <span style={{ color: '#f88' }}>
                {t('videoPreview.localFileWarning.text', { url: sharedVideoUrl })}{' '}
                <button type="button" onClick={() => onSetVideoUrl('')} style={{ fontSize: 12 }}>
                  {t('videoPreview.localFileWarning.clearLink')}
                </button>
                .
              </span>
            )}
            {!sharedIsFileUrl && <span>{t('videoPreview.noVideo')}</span>}
            {/* Proposition de rechargement du fichier local mémorisé pour ce projet (§9, Ajouté
                21/09/2026, sur demande) — voir le commentaire sur `rememberedLocalMediaName` dans
                les Props ci-dessus. Un clic sur « Recharger » ouvre le sélecteur de fichier dédié
                (EditorPage.tsx, `localMediaReloadInputRef`) : un geste utilisateur explicite reste
                indispensable, aucune page web ne pouvant rouvrir un fichier du disque sans lui
                (voir lib/projectMemory.ts). */}
            {rememberedLocalMediaName && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  fontSize: 12,
                }}
              >
                <span>
                  {t('videoPreview.rememberedLocalMedia.text', { name: rememberedLocalMediaName })}
                </span>
                <button type="button" onClick={onReloadLocalMedia}>
                  {t('videoPreview.rememberedLocalMedia.reloadButton')}
                </button>
                <button
                  type="button"
                  onClick={onDismissRememberedLocalMedia}
                  title={t('videoPreview.rememberedLocalMedia.dismissTitle')}
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {hasMedia && showPlayer && transport && (
        <PlayerBar
          key={`${videoKey}-${playerGeneration}`}
          playerRef={playerRef}
          currentTimeMs={currentTimeMs}
          frameRate={frameRate}
          transport={transport}
        />
      )}
    </div>
  );
}

export const VideoPreview = forwardRef(VideoPreviewImpl);
VideoPreview.displayName = 'VideoPreview';
