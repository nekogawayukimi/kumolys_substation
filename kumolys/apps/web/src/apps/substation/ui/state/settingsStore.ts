import { create } from 'zustand';

// Réglages globaux de l'application (§9 "Paramètres de l'application", Ajouté 13/09/2026, sur
// demande) — mirroir client du store serveur settingsStore.ts, chargés une fois au montage de
// App.tsx (comme fetchMe côté authStore) via GET /api/settings, une route PUBLIQUE : HomePage
// doit savoir si l'accès anonyme est autorisé (et lire le sous-titre/footer de la page de
// connexion) avant même qu'une session existe, donc ce store ne dépend pas de useAuthStore.

interface SettingsState {
  loginSubtitle: string | null;
  loginFooter: string | null;
  allowAnonymous: boolean;
  // Connexion Nextcloud (§9 "OAuth2 Nextcloud", Implémenté 13/09/2026, sur demande) —
  // `nextcloudEnabled` est renvoyé à TOUT le monde (LoginForm en a besoin pour savoir si le
  // bouton "Se connecter avec Nextcloud" doit apparaître) ; les trois champs suivants ne sont
  // renvoyés par le serveur qu'à un admin (voir routes/settings.ts) — `null`/`false` pour
  // quiconque d'autre, sans que ça n'affecte rien côté UI publique puisque seul
  // AdminSettingsModal (admin uniquement) les lit. `nextcloudClientSecretSet` plutôt que la
  // clé elle-même : jamais réenvoyée en clair une fois enregistrée, comme un champ mot de
  // passe classique.
  nextcloudEnabled: boolean;
  nextcloudBaseUrl: string | null;
  nextcloudClientId: string | null;
  nextcloudClientSecretSet: boolean;
  // Premier compte admin à créer (§9 "Authentification", Ajouté 15/09/2026, sur demande
  // explicite : "Rends le mot de passe admin choisissable directement sur l'interface au lieu
  // de le générer sur les logs") — vrai tant qu'aucun compte n'existe sur ce serveur (table
  // `users` vide), lu par HomePage.tsx pour afficher AdminSetupForm à la place de la page de
  // connexion normale. `false` par défaut ici : ne s'affiche qu'après la réponse de
  // `/api/settings`, jamais avant (voir `loaded`, même logique que `allowAnonymous`).
  needsAdminSetup: boolean;
  loaded: boolean;
  fetchSettings: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  loginSubtitle: null,
  loginFooter: null,
  allowAnonymous: true,
  nextcloudEnabled: false,
  nextcloudBaseUrl: null,
  nextcloudClientId: null,
  nextcloudClientSecretSet: false,
  needsAdminSetup: false,
  loaded: false,
  // Réglages d'application de Moetomo (connexion, Nextcloud) : gérés par Kumolys.
  // Pas de transcription Whisper dans le cloud.
  fetchSettings: () => {
    set({ loaded: true });
    return Promise.resolve();
  },
}));
