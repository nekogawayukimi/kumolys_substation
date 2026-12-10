// Fichier audio local (§5.3/§10, Ajouté 15/09/2026, sur demande) : miroir de localVideo.ts pour
// un import AUDIO SEUL depuis le menu Vidéo/Audio → Importer un fichier audio — permet d'écouter
// la piste et de voir sa waveform (§5.5) sans fichier vidéo. Un seul média local actif à la fois
// dans VideoPreview (voir EditorPage.tsx : choisir l'un retire l'autre, comme pour le
// vidéo/distant déjà en place) ; sans calque vidéo sur lequel superposer le rendu ASS stylé
// (JASSUB), les sous-titres actifs sont affichés en texte brut par-dessus le lecteur audio à la
// place — voir le commentaire sur `isAudioOnly` dans VideoPreview.tsx.

// Comme pour LocalVideoMimeType (voir localVideo.ts), Vidstack a besoin du type MIME explicite
// pour une URL `blob:` (pas d'extension à en déduire) — repli sur `audio/mpeg` (MP3, le plus
// large support navigateur) pour une extension/un type non reconnu.
export type LocalAudioMimeType =
  | 'audio/mpeg'
  | 'audio/ogg'
  | 'audio/wav'
  | 'audio/webm'
  | 'audio/mp4'
  | 'audio/flac'
  | 'audio/aac';

const KNOWN_AUDIO_TYPES: readonly LocalAudioMimeType[] = [
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/mp4',
  'audio/flac',
  'audio/aac',
];

export function guessLocalAudioType(file: File): LocalAudioMimeType {
  if ((KNOWN_AUDIO_TYPES as readonly string[]).includes(file.type))
    return file.type as LocalAudioMimeType;
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'oga' || ext === 'ogg') return 'audio/ogg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'weba') return 'audio/webm';
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'flac') return 'audio/flac';
  if (ext === 'aac') return 'audio/aac';
  return 'audio/mpeg';
}
