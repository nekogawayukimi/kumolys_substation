import { createContext, useContext } from 'react';
import type { CollabSession } from '../../collab';
import type { WindowFile } from '../../desktop/windows';
import type { ProjectReader } from './projectDoc';

/** Ce que la fenêtre Substation de Kumolys donne à l'éditeur repris de Moetomo. */
export interface SubstationEnv {
  file: WindowFile;
  fileId: number;
  session: CollabSession;
  reader: ProjectReader;
  canWrite: boolean;
  /** Peut repartager le fichier (gestion de l'accès dans Fichiers). */
  canShare: boolean;
  user: { id: number; displayName: string; isAdmin: boolean; avatarVersion?: string | null };
  /** Écrit le projet dans le fichier (Ctrl+S, enregistrement automatique). */
  save: () => Promise<void>;
  /** Retour à l'accueil (app Android et de bureau) ; absent dans le cloud. */
  onClose?: () => void;
}

export const SubstationContext = createContext<SubstationEnv | null>(null);

export function useSubstationEnv(): SubstationEnv {
  const env = useContext(SubstationContext);
  if (!env) throw new Error('Substation : contexte manquant.');
  return env;
}
