const STORAGE_KEY = 'moetomo-author-name';

/**
 * Identité d'auteur côté client — utilisée pour attribuer l'historique et la présence temps
 * réel (§5.14) quand aucun compte n'est lié : accès par lien seul (§5.1, sans authentification),
 * ou compte admin qui n'a pas encore personnalisé son nom affiché (voir useAuthorName, §9
 * "Authentification" — lien nom affiché/compte, Ajouté 13/09/2026, sur demande). Pour un compte
 * non-admin, ce nom local n'est jamais utilisé : voir useAuthorName.
 */

/** Valeur brute stockée localement, sans repli sur "Anonyme" (utile pour distinguer "jamais
 *  personnalisé" de "personnalisé" — voir useAuthorName, cas admin). */
export function getLocalAuthorName(): string | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // localStorage indisponible (navigation privée, etc.).
  }
  return null;
}

export function getAuthorName(): string {
  return getLocalAuthorName() ?? 'Anonyme';
}

/** Change le nom d'auteur local et prévient le reste de l'application (voir useAuthorName).
 *  N'est pertinent que pour un accès sans compte, ou un compte admin (voir useAuthorName) — le
 *  code appelant est responsable de ne pas exposer cette action sinon (menu Compte). */
export function renameAuthor(name: string): string {
  const trimmed = name.trim() || 'Anonyme';
  try {
    window.localStorage.setItem(STORAGE_KEY, trimmed);
  } catch {
    // ignore
  }
  document.dispatchEvent(new CustomEvent('ms:author-changed', { detail: { name: trimmed } }));
  return trimmed;
}
