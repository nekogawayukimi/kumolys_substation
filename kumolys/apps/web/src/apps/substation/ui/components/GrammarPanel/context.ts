import { createContext, useContext } from 'react';

/** Actions du correcteur qui modifient le fichier (en-tête [Script Info]), fournies par EditorPage. */
export interface GrammarActions {
  canWrite: boolean;
  addProjectWord: (word: string) => void;
}

export const GrammarActionsContext = createContext<GrammarActions>({
  canWrite: false,
  addProjectWord: () => undefined,
});

export function useGrammarActions(): GrammarActions {
  return useContext(GrammarActionsContext);
}
