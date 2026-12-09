import type { FileEntry } from '@kumolys/shared';
import { parentPath } from '@kumolys/shared';
import { FilePickerDialog } from '../files/FilePickerDialog';
import { useSubstationEnv } from './SubstationContext';
import { useT } from './ui/lib/i18n';
import { kumolysMediaUrl } from './waveform/media';

interface Props {
  open: boolean;
  onClose: () => void;
  onPick: (videoUrl: string, path: { space: string; path: string }) => void;
}

const isMedia = (e: FileEntry) => /^(video|audio)\//.test(e.mime);

/**
 * Choix d'une vidéo ou d'un audio dans Kumolys (Personnel, dossiers de groupe, dossiers
 * serveur, partages) : le lien est enregistré dans le projet, donc chaque co-éditeur qui peut
 * ouvrir ce fichier a la même vidéo, sans la télécharger en entier.
 */
export function KumolysMediaPicker({ open, onClose, onPick }: Props) {
  const t = useT();
  const env = useSubstationEnv();
  if (!open) return null;
  // Un fichier partagé seul (chemin « / ») : on part du dernier dossier choisi.
  // Fichier de l'ordinateur (app de bureau) : l'espace « local » n'existe pas sur l'instance.
  const start =
    env.file.path === '/' || env.file.space === 'local'
      ? undefined
      : { space: env.file.space, path: parentPath(env.file.path) };
  return (
    <FilePickerDialog
      mode="files"
      multiple={false}
      title={t('kumolysMedia.title')}
      pickLabel={t('kumolysMedia.pick')}
      acceptLabel={t('kumolysMedia.hint')}
      accept={isMedia}
      start={start}
      rememberKey="substation-video"
      onPick={({ entries, space }) => {
        const e = entries[0];
        if (e) onPick(kumolysMediaUrl(e.id, e.name), { space, path: e.path });
        onClose();
      }}
      onClose={onClose}
    />
  );
}
