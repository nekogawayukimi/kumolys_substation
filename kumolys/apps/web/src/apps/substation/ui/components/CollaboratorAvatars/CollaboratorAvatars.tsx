import { useState } from 'react';
import { avatarColorFor, avatarInitials } from '../../lib/avatar';
import { t } from '../../lib/i18n';

interface Collaborator {
  socketId: string;
  author: string;
  avatar: string | null;
}

interface Props {
  collaborators: Collaborator[];
  ownSocketId?: string;
  /** Défini uniquement pour un accès sans compte (§9) : clic sur son propre avatar pour se
   *  renommer — voir AppHeader, qui ne le fournit que dans ce cas (un compte connecté se
   *  renomme depuis "Gérer les utilisateurs", réservé aux admins, pas du tout sinon). */
  onSelfClick?: () => void;
}

const AVATAR_SIZE = 26;

/**
 * Avatars ronds des personnes ayant ce projet ouvert en ce moment (§5.14, Ajouté 13/09/2026, sur
 * demande — remplace le bouton "nom d'auteur" qui vivait auparavant à cet endroit de l'en-tête
 * pour un admin, désormais dans AdminUsersModal). Pseudo affiché au survol (`title`). Léger
 * chevauchement façon "facepile" (Slack/Discord) ; propre avatar mis en avant par un liseré.
 * Photo réelle (`avatar`, §9 "Gestion des utilisateurs", Ajouté 13/09/2026, sur demande) si le
 * compte connecté en a personnalisé une, sinon repli sur l'avatar généré (couleur + initiales),
 * y compris quand la photo ne se charge pas (retirée entre-temps).
 */
export function CollaboratorAvatars({ collaborators, ownSocketId, onSelfClick }: Props) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  if (collaborators.length === 0) return null;

  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {collaborators.map((c, i) => {
        const isSelf = c.socketId === ownSocketId;
        const clickable = isSelf && Boolean(onSelfClick);
        const photo = c.avatar && !failed.has(c.avatar) ? c.avatar : null;
        return (
          <div
            key={c.socketId}
            onClick={clickable ? onSelfClick : undefined}
            title={isSelf ? t('collaboratorAvatars.selfTitle', { author: c.author }) : c.author}
            style={{
              width: AVATAR_SIZE,
              height: AVATAR_SIZE,
              borderRadius: '50%',
              background: photo ? undefined : avatarColorFor(c.author),
              overflow: 'hidden',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 10,
              fontWeight: 700,
              marginLeft: i === 0 ? 0 : -8,
              border: isSelf ? '2px solid var(--ms-text)' : '2px solid var(--ms-bg-panel)',
              boxSizing: 'content-box',
              cursor: clickable ? 'pointer' : 'default',
              userSelect: 'none',
            }}
          >
            {photo ? (
              <img
                src={photo}
                alt=""
                draggable={false}
                onError={() => setFailed((prev) => new Set(prev).add(photo))}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            ) : (
              avatarInitials(c.author)
            )}
          </div>
        );
      })}
    </div>
  );
}
