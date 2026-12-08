import { useSubstationEnv } from '../../SubstationContext';

export type ProjectRole = 'owner' | 'manager' | 'editor' | null;

/**
 * Rôle sur le projet : dans Kumolys, ce sont les droits de Fichiers sur le fichier.
 * Le partage se règle dans Fichiers (bouton Partager), d'où « manager » seulement pour
 * qui peut repartager le fichier.
 */
export function useProjectRole(_shareToken: string): ProjectRole {
  const env = useSubstationEnv();
  if (env.canShare) return 'manager';
  return env.canWrite ? 'editor' : null;
}
