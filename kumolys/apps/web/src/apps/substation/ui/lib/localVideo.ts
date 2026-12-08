// Fichier vidéo local (§5.3) : petite aide partagée entre EditorPage (choix/retrait du fichier,
// remonté depuis le menu Fichier → Import vidéo locale) et VideoPreview (lecture). Voir aussi
// apps/web/src/lib/localWaveform.ts pour la génération de la waveform d'un fichier local.

// Vidstack déduit le type d'une source à partir de l'extension de l'URL ; une URL `blob:`
// (fichier local) n'en a pas, donc le type doit être fourni explicitement, sous peine de
// l'erreur « could not find a loader for any of the given media sources ». On se limite aux
// types vidéo reconnus par Vidstack (`VideoMimeType`), avec `video/mp4` en repli pour un
// conteneur non reconnu par le navigateur (ex. `.mkv`) — beaucoup de navigateurs savent tout de
// même le lire une fois le lecteur natif sollicité.
export type LocalVideoMimeType = 'video/mp4' | 'video/webm' | 'video/ogg';

export function guessLocalVideoType(file: File): LocalVideoMimeType {
  if (file.type === 'video/mp4' || file.type === 'video/webm' || file.type === 'video/ogg')
    return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'webm') return 'video/webm';
  if (ext === 'ogv' || ext === 'ogg') return 'video/ogg';
  return 'video/mp4';
}
