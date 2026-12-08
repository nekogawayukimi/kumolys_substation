import { apiFetch } from './http';

/**
 * Mémorisation propre au compte utilisateur, PAR PROJET (§9, Ajouté 21/09/2026, sur demande :
 * « à l'ouverture du projet, sélectionner la ligne où on était l'autre fois » et « mémoriser
 * l'emplacement local de la vidéo si déjà chargée ultérieurement et la recharger », toutes deux
 * explicitement qualifiées de « mémorisation propre au compte utilisateur sur le projet ») —
 * même principe que les catégories de « Mes projets » (voir HomePage.tsx, clé `projectCategories`
 * du même blob) : deux nouvelles clés de PREMIER NIVEAU dans le blob JSON `users.preferences`
 * (voir authStore.ts/routes/preferences.ts côté serveur — fusion superficielle d'UN SEUL niveau,
 * donc toujours envoyer ici l'objet COMPLET de la clé, jamais un sous-champ seul), chacune une
 * table `shareToken -> valeur`.
 *
 * Volontairement SÉPARÉ de `uiStore`/`lib/preferences.ts` (réglages globaux communs à TOUS les
 * projets — zoom, pré-roll, unité de temps...) : ceci est une donnée PROPRE À CHAQUE PROJET,
 * jamais affichée/modifiée comme un réglage dans une modale de préférences, donc pas besoin du
 * mécanisme de sauvegarde différée générique déclenché par TOUT changement de `uiStore` (voir
 * state/authStore.ts, `scheduleAccountPreferencesSave`) — un débounce dédié, plus court, suffit
 * ici (une sélection de ligne change bien plus souvent qu'un réglage global).
 *
 * Concernant le fichier vidéo local : pour des raisons de sécurité navigateur, AUCUNE page web ne
 * peut réellement ré-ouvrir automatiquement un fichier du disque de l'utilisateur sans qu'un
 * accès réutilisable ait été explicitement accordé au préalable — un `<input type="file">` ne
 * peut pas être pré-rempli programmatiquement, et il n'existe pas d'équivalent universel (la
 * File System Access API, seule à permettre de conserver un `FileSystemFileHandle` réellement
 * rechargeable, n'est disponible que sur Chromium — voir `lib/localMediaFileHandle.ts`). Ce
 * module reste donc, pour TOUS les navigateurs/appareils, le repli universel : mémorise le NOM
 * (et une empreinte taille/date de modification) du dernier fichier choisi pour ce projet — pas
 * un accès disque réel — pour qu'EditorPage.tsx puisse au minimum proposer un bandeau
 * « Recharger » en un clic (VideoPreview.tsx), plutôt que d'obliger à rouvrir le menu Fichier et
 * à retrouver le bon fichier de mémoire. **Sur Chromium (Ajouté 21/09/2026, sur demande : «
 * mémoriser l'emplacement exact de la vidéo [...] et la recharger automatiquement sur le
 * lecteur »)**, `lib/localMediaFileHandle.ts` complète ce module par un VRAI handle réutilisable,
 * mémorisé séparément (localement, dans l'IndexedDB de ce navigateur précis — un
 * `FileSystemFileHandle` ne se sérialise pas en JSON, donc pas question de le faire transiter
 * par le blob `users.preferences` ci-dessus) : quand ce handle existe et que son autorisation
 * d'accès est encore valide, EditorPage.tsx recharge alors le fichier de façon RÉELLEMENT
 * automatique, sans même afficher ce bandeau.
 */

export interface LocalMediaMemory {
  kind: 'video' | 'audio';
  name: string;
  size: number;
  lastModified: number;
}

interface ProjectMemoryPrefs {
  lastSelectedLine?: Record<string, string>;
  localMediaMemory?: Record<string, LocalMediaMemory>;
}

async function fetchPrefs(): Promise<ProjectMemoryPrefs> {
  try {
    const res = await apiFetch('/api/preferences');
    if (!res.ok) return {};
    return (await res.json()) as ProjectMemoryPrefs;
  } catch {
    // Pas d'utilisateur connecté (accès par lien seul, §5.1), ou requête échouée : pas de
    // mémorisation possible, comportement inchangé (sélection/vidéo locale non restaurées).
    return {};
  }
}

/** Lecture ponctuelle (appelée une fois à l'ouverture d'un projet, voir EditorPage.tsx) — pas de
 *  cache local : les préférences ont pu changer depuis un autre appareil/onglet entre-temps. */
export async function fetchProjectMemory(
  shareToken: string,
): Promise<{ lastSelectedLineId: string | null; localMedia: LocalMediaMemory | null }> {
  const prefs = await fetchPrefs();
  return {
    lastSelectedLineId: prefs.lastSelectedLine?.[shareToken] ?? null,
    localMedia: prefs.localMediaMemory?.[shareToken] ?? null,
  };
}

let saveLineTimer: ReturnType<typeof setTimeout> | null = null;
const SAVE_LINE_DEBOUNCE_MS = 600;

/** Sauvegarde différée (600ms — plus courte que le débounce générique de 800ms de
 *  state/authStore.ts : une sélection de ligne est une action bien plus locale/fréquente qu'un
 *  réglage, notamment lors d'une navigation rapide Flèche Haut/Bas ou Z/X) de la ligne PRIMAIRE
 *  actuellement sélectionnée, pour CE projet précis (les autres projets de `lastSelectedLine`,
 *  relus juste avant l'écriture, restent intacts — voir la fusion superficielle évoquée
 *  ci-dessus). Un appel annule le précédent tant qu'il n'a pas encore été exécuté : seule la
 *  DERNIÈRE sélection d'une rafale est effectivement persistée. */
export function scheduleSaveLastSelectedLine(shareToken: string, lineId: string): void {
  if (saveLineTimer) clearTimeout(saveLineTimer);
  saveLineTimer = setTimeout(() => {
    void (async () => {
      const prefs = await fetchPrefs();
      const current = prefs.lastSelectedLine ?? {};
      if (current[shareToken] === lineId) return;
      const next = { ...current, [shareToken]: lineId };
      try {
        await apiFetch('/api/preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lastSelectedLine: next }),
        });
      } catch {
        // Pas bloquant : la prochaine sélection (ou le prochain chargement) retentera.
      }
    })();
  }, SAVE_LINE_DEBOUNCE_MS);
}

/** Enregistre (ou efface, si `memory` vaut `null`) le fichier local mémorisé pour ce projet. Pas
 *  de débounce ici : appelé seulement au choix explicite d'un fichier ou au rejet du bandeau de
 *  proposition de rechargement (voir EditorPage.tsx) — jamais en rafale, contrairement à la
 *  sélection de ligne ci-dessus. */
export async function saveLocalMediaMemory(
  shareToken: string,
  memory: LocalMediaMemory | null,
): Promise<void> {
  const prefs = await fetchPrefs();
  const current = prefs.localMediaMemory ?? {};
  const next = { ...current };
  if (memory) next[shareToken] = memory;
  else delete next[shareToken];
  try {
    await apiFetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ localMediaMemory: next }),
    });
  } catch {
    // Pas bloquant.
  }
}
