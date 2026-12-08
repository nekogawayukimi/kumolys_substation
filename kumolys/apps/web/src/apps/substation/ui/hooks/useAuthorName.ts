import { useEffect, useState } from 'react';
import { useAuthStore } from '../state/authStore';
import { getLocalAuthorName } from '../lib/author';

/**
 * Nom d'auteur effectif pour l'historique et la présence temps réel (§5.14/§9, Ajouté
 * 13/09/2026, sur demande : "lier le nom affiché... au compte utilisateur et ne pas permettre
 * de le modifier si on n'est pas administrateur"). Deux cas :
 * - Compte connecté (admin ou non) : `user.displayName ?? user.username`, `editable: false` —
 *   simplifié le 13/09/2026, sur demande ("En tant qu'administrateur, je dois pouvoir modifier
 *   ... le nom de chaque utilisateur") : un admin dispose désormais d'un vrai écran de gestion
 *   par utilisateur (identifiant + nom + photo + mot de passe, voir AdminUsersModal) pour
 *   modifier N'IMPORTE QUEL compte, y compris le sien — l'ancien raccourci "admin peut
 *   personnaliser rapidement SON PROPRE nom d'auteur" (`renameAuthor` déclenché depuis
 *   l'en-tête) est donc retiré, redondant avec ce nouvel écran et incohérent avec "ne pas
 *   permettre de le modifier si on n'est pas administrateur" appliqué à la lettre (un admin qui
 *   se renomme lui-même passe désormais par la même porte que pour renommer un autre compte).
 * - Aucun compte (accès par lien seul, §5.1) : nom local existant, librement modifiable comme
 *   avant l'authentification — il n'y a alors aucun compte auquel le lier.
 *
 * Utilisé à la fois par `useRealtimeProject` (source de vérité de l'attribution effective,
 * propagée à LineEditor/SubtitleGrid/RetimeModal/SpellcheckModal/FrenchCorrectionsModal via
 * EditorPage) et par `AppHeader`/`CollaboratorAvatars` (affichage), pour que les deux restent
 * strictement cohérents.
 */
export function useAuthorName(): { name: string; editable: boolean } {
  const user = useAuthStore((s) => s.user);
  const [localName, setLocalName] = useState<string | null>(getLocalAuthorName());

  useEffect(() => {
    function onAuthorChanged(e: Event) {
      const detail = (e as CustomEvent<{ name: string }>).detail;
      if (detail?.name) setLocalName(detail.name);
    }
    document.addEventListener('ms:author-changed', onAuthorChanged);
    return () => document.removeEventListener('ms:author-changed', onAuthorChanged);
  }, []);

  if (user) {
    return { name: user.displayName || user.username, editable: false };
  }
  return { name: localName ?? 'Anonyme', editable: true };
}

/** Photo de profil effective pour la présence temps réel (§9, Ajouté 13/09/2026, sur demande) —
 * `null` pour un visiteur anonyme (pas de compte dont tirer une photo) ou un compte sans avatar
 * personnalisé : voir `CollaboratorAvatars`/`lib/avatar.ts` pour le repli sur l'avatar généré
 * dans ce cas. Séparé de `useAuthorName` (plutôt qu'un objet combiné) : les deux sources
 * (`useAuthStore`) sont indépendantes et certains appelants n'ont besoin que de l'un des deux. */
export function useAuthorAvatar(): string | null {
  const user = useAuthStore((s) => s.user);
  return user?.avatar ?? null;
}
