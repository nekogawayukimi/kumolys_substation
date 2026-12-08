// Avatars ronds "façon initiales" pour la présence temps réel dans l'en-tête (§5.14, Ajouté
// 13/09/2026, sur demande) — repli pour qui n'a pas (encore) de vraie photo de profil : compte
// local sans avatar personnalisé, visiteur anonyme, ou compte Nextcloud avant que l'OAuth2 soit
// implémenté (§9 "Gestion des utilisateurs", photos ajoutées le 13/09/2026 — voir
// lib/avatarUpload.ts et CollaboratorAvatars, qui affiche la vraie photo dès qu'elle existe).
// Couleur déterministe (hash simple du nom) : la même personne garde la même couleur d'une
// session à l'autre, sans avoir besoin de la stocker.

const AVATAR_COLORS = [
  '#e0503c', // rouge (--ms-error)
  '#3d8bfd', // bleu (--ms-accent)
  '#58c778', // vert
  '#e0a72c', // ambre (--ms-warning)
  '#a06cd5', // violet
  '#2cb1b0', // sarcelle
  '#d54f8c', // rose
  '#6c8ee0', // bleu-gris
];

export function avatarColorFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function avatarInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
