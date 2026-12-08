import { apiFetch } from '../lib/http';
import { create } from 'zustand';
import { useUiStore } from './uiStore';
import { applyPreferences, snapshotPreferences } from '../lib/preferences';

/**
 * Store d'authentification (§9, Ajouté 13/09/2026, sur demande) — mirroir client du store
 * serveur `authStore.ts`. `status` distingue explicitement "on ne sait pas encore" (`loading`,
 * le temps du premier `fetchMe()` au montage de `App.tsx`) de "on sait qu'il n'y a personne de
 * connecté" (`anonymous`), pour éviter un flash "non connecté" au chargement initial.
 *
 * Possède aussi la synchronisation des préférences liées au compte (Ajouté 13/09/2026, sur
 * demande — voir lib/preferences.ts) : chargées depuis le serveur dès qu'une session devient
 * active (fetchMe/login), puis sauvegardées automatiquement (débounce) à chaque changement de
 * `uiStore` tant qu'un compte est connecté. Ce fichier importe donc `uiStore.ts` (jamais
 * l'inverse, pour ne pas créer de cycle) — reste malgré tout un module conceptuellement séparé,
 * rien ici ne concerne l'état d'affichage de l'éditeur lui-même.
 */

export type AccountProvider = 'local' | 'nextcloud';

export interface AuthUser {
  id: string;
  username: string;
  isAdmin: boolean;
  // §9 "Gestion des utilisateurs" (Ajouté 13/09/2026, sur demande) — voir authStore.ts côté
  // serveur pour le détail. `displayName`/`avatar` : `null` tant que non personnalisés (repli
  // sur `username`/l'avatar généré, voir useAuthorName.ts/lib/avatar.ts).
  displayName: string | null;
  avatar: string | null;
  provider: AccountProvider;
  // §9 "Compteur de caractères (CPS)" (Ajouté 13/09/2026, sur demande) — préréglage CPS
  // explicitement assigné à ce compte par un admin, `null` tant qu'aucun ne l'a été (le compte
  // suit alors dynamiquement le préréglage par défaut). Sert uniquement à `CpsPresetsModal` pour
  // présélectionner le bon choix dans le menu déroulant de chaque utilisateur — PAS à afficher
  // les seuils CPS eux-mêmes, voir `useEffectiveCpsSettings.ts` pour ça à la place.
  cpsPresetId: string | null;
  // §9 "Gestion des utilisateurs" (Ajouté 17/09/2026, sur demande) — bascule admin réversible,
  // affichée dans `AdminUsersModal` (badge + bouton Suspendre/Réactiver). Un compte suspendu ne
  // peut de toute façon jamais atteindre `useAuthStore` pour lui-même (sa propre session est
  // rejetée côté serveur, voir authStore.ts serveur `getUserBySessionToken`) — ce champ ne sert
  // qu'à un ADMIN consultant la liste des comptes d'autrui.
  suspended: boolean;
}

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface LoginResult {
  ok: boolean;
  message?: string;
}

interface AuthState {
  user: AuthUser | null;
  status: AuthStatus;
  fetchMe: () => Promise<void>;
  login: (username: string, password: string) => Promise<LoginResult>;
  // §9 "Authentification" (Ajouté 15/09/2026, sur demande explicite : "Rends le mot de passe
  // admin choisissable directement sur l'interface au lieu de le générer sur les logs") — crée
  // le tout premier compte admin (POST /auth/setup-admin, voir routes/auth.ts) depuis
  // AdminSetupForm.tsx (affiché par HomePage.tsx tant que `useSettingsStore().needsAdminSetup`
  // est vrai) et ouvre directement une session, comme `login` ci-dessus.
  setupAdmin: (username: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  // §9 "Gestion des utilisateurs" : renommage/avatar/statut admin en temps réel (Ajouté
  // 13/09/2026, sur demande "si un admin renomme un autre compte, renommer en temps réel sur
  // l'interface de tout le monde") — appelé par useAccountLiveSync.ts sur réception de
  // l'évènement socket `account:updated` (room `user:${id}` propre à ce compte, voir
  // accountEvents.ts côté serveur). Remplace intégralement `user` : le serveur envoie toujours
  // l'objet complet à jour, jamais un partiel.
  applyAccountUpdate: (user: AuthUser) => void;
}

// Évite de renvoyer immédiatement au serveur les valeurs qu'on vient tout juste d'en recevoir
// (hydrateFromAccount déclenche elle aussi un changement de uiStore, qui sinon programmerait
// une sauvegarde redondante — inoffensif mais inutile).
let isApplyingAccountPreferences = false;

async function loadAccountPreferences(): Promise<void> {
  try {
    const res = await apiFetch('/api/preferences');
    if (!res.ok) return;
    const prefs = await res.json();
    isApplyingAccountPreferences = true;
    applyPreferences(prefs);
  } catch {
    // Pas bloquant : l'utilisateur garde ses préférences locales/par défaut.
  } finally {
    isApplyingAccountPreferences = false;
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const PREFERENCES_SAVE_DEBOUNCE_MS = 800;

function scheduleAccountPreferencesSave(): void {
  if (isApplyingAccountPreferences) return;
  if (!useAuthStore.getState().user) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    apiFetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshotPreferences()),
    }).catch(() => {
      // Pas bloquant : la prochaine modification (ou le prochain chargement) retentera.
    });
  }, PREFERENCES_SAVE_DEBOUNCE_MS);
}

// Abonnements globaux (une seule fois, au chargement du module) plutôt que dans un effet React
// d'un composant précis : la sauvegarde doit couvrir TOUT changement de préférence où qu'il ait
// lieu (EditorPage, WaveformTimeline, FindReplaceModal, AppHeader...), pas seulement pendant
// qu'un composant particulier est monté.
useUiStore.subscribe(scheduleAccountPreferencesSave);
document.addEventListener('ms:language-changed', scheduleAccountPreferencesSave);

export const useAuthStore = create<AuthState>((set) => ({
  // Dans Kumolys, le compte est celui du bureau (SubstationApp appelle setKumolysUser) :
  // pas de connexion, d'inscription ni de déconnexion propres à Substation.
  user: null,
  status: 'loading',
  fetchMe: async () => {
    await loadAccountPreferences();
  },
  login: () => Promise.resolve({ ok: false, message: 'Connexion gérée par Kumolys.' }),
  setupAdmin: () => Promise.resolve({ ok: false, message: 'Connexion gérée par Kumolys.' }),
  logout: () => Promise.resolve(),
  applyAccountUpdate: (user) => {
    set({ user, status: 'authenticated' });
  },
}));

/** Compte du bureau Kumolys, transmis à l'éditeur repris de Moetomo. */
export function setKumolysUser(user: {
  id: number;
  displayName: string;
  isAdmin: boolean;
  username: string;
}): void {
  const current = useAuthStore.getState().user;
  if (current && current.id === String(user.id) && current.displayName === user.displayName) return;
  useAuthStore.setState({
    user: {
      id: String(user.id),
      username: user.username,
      isAdmin: user.isAdmin,
      displayName: user.displayName,
      avatar: null,
      provider: 'local',
      cpsPresetId: null,
      suspended: false,
    },
    status: 'authenticated',
  });
  void loadAccountPreferences();
}
