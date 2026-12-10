/** Nom d'auteur choisi dans Préférences › Général (Kumolys SubLime, sans compte d'instance). */
const KEY = 'kumolys.authorName';

export function storedAuthor(): string {
  try {
    return localStorage.getItem(KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setStoredAuthor(name: string): void {
  try {
    if (name.trim()) localStorage.setItem(KEY, name.trim());
    else localStorage.removeItem(KEY);
  } catch {
    // Stockage indisponible : le nom du compte de l'ordinateur reste utilisé.
  }
}
