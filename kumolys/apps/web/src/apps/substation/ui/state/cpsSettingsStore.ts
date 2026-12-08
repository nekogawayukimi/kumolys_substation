import { apiFetch } from '../lib/http';
import { create } from 'zustand';
import type { CpsSettings } from '@kumolys/subtitle-core';
import { DEFAULT_CPS_SETTINGS } from '@kumolys/subtitle-core';

/**
 * Seuils CPS EFFECTIFS pour l'AFFICHAGE (§9 "Compteur de caractères (CPS)", Ajouté 13/09/2026,
 * sur demande "possibilité de paramétrage du cps global sur l'administration avec plusieurs
 * préréglages nommés qu'on peut attribuer aux utilisateurs") — remplace la lecture de
 * `project.cpsSettings` (SubtitleGrid.tsx) : les seuils CPS ne sont plus une donnée du projet
 * (qui n'exposait de toute façon aucune UI pour les modifier), mais une préférence résolue par
 * COMPTE (préréglage assigné par un admin, ou le préréglage marqué par défaut à défaut
 * d'assignation explicite) — voir `GET /api/cps-settings/effective`
 * (apps/server/src/routes/cpsPresets.ts), qui fait la résolution côté serveur.
 *
 * `DEFAULT_CPS_SETTINGS` sert de valeur de repli avant la première résolution (au montage de
 * `App.tsx`) plutôt que `null`/`undefined` : la grille peut toujours calculer un CPS, avec les
 * valeurs historiques (42/17/19) le temps que la vraie valeur arrive — évite un écran sans
 * aucune couleur de statut CPS pendant ce court instant.
 */
interface CpsSettingsState {
  settings: CpsSettings;
  fetchEffective: () => Promise<void>;
}

export const useCpsSettingsStore = create<CpsSettingsState>((set) => ({
  settings: DEFAULT_CPS_SETTINGS,
  fetchEffective: async () => {
    try {
      const res = await apiFetch('/api/cps-settings/effective');
      if (!res.ok) return;
      const settings: CpsSettings = await res.json();
      set({ settings });
    } catch {
      // Pas bloquant : on garde la valeur précédente (le repli par défaut au tout premier
      // chargement, ou la dernière valeur résolue avec succès sinon).
    }
  },
}));
