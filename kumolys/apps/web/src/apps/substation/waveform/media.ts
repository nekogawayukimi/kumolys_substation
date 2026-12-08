import { BlobSource, UrlSource, type Source } from 'mediabunny';

/**
 * Média d'un fichier de sous-titres : un fichier de l'appareil, ou l'adresse d'un fichier de
 * Kumolys (lu par morceaux, avec les droits de la personne connectée).
 */
export type MediaInput = File | string;

export function mediaSource(media: MediaInput): Source {
  return typeof media === 'string' ? new UrlSource(media) : new BlobSource(media);
}

/** Empreinte du média, pour savoir si une forme d'onde partagée lui correspond. */
export function mediaKey(media: MediaInput): string {
  return typeof media === 'string' ? media : `${media.name}|${media.size}`;
}

/** Fichier de Kumolys choisi comme vidéo d'un projet : « kumolys:file:<id>/<nom> ». */
const KUMOLYS_MEDIA = /^kumolys:file:(\d{1,15})\/([^/]{1,255})$/;

export function kumolysMediaUrl(id: number, name: string): string {
  return `kumolys:file:${id}/${name.replace(/\//g, '_')}`;
}

export function parseKumolysMedia(value: string | undefined): { id: number; name: string } | null {
  const m = value ? KUMOLYS_MEDIA.exec(value) : null;
  return m ? { id: Number(m[1]), name: m[2] } : null;
}

/** Adresse lisible par le navigateur pour un média Kumolys. */
export function kumolysContentUrl(id: number): string {
  return `/api/v1/files/${id}/content`;
}

/** Identifiant du fichier d'une adresse rendue par kumolysContentUrl, sinon null. */
export function kumolysIdOfContentUrl(url: string): number | null {
  const m = /^\/api\/v1\/files\/(\d{1,15})\/content$/.exec(url);
  return m ? Number(m[1]) : null;
}

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus)$/i;

/**
 * Type à donner au lecteur (l'adresse de contenu n'a pas d'extension). Ce type ne sert qu'à
 * choisir entre lecteur vidéo et lecteur audio : le navigateur reconnaît ensuite le format en
 * lisant le fichier. Il doit donc rester un type que le lecteur (Vidstack) connaît, sinon
 * aucune source n'est retenue et l'image reste noire : c'était le cas des .mkv (video/x-matroska,
 * inconnu), des .wav et des .aac. Même choix que pour un fichier de l'appareil (localVideo.ts).
 */
export function guessMediaType(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (AUDIO_EXT.test(name))
    return (
      {
        m4a: 'audio/mp4',
        aac: 'audio/mp4',
        flac: 'audio/flac',
        ogg: 'audio/ogg',
        oga: 'audio/ogg',
        opus: 'audio/ogg',
      }[ext] ?? 'audio/mpeg'
    );
  return { webm: 'video/webm', ogv: 'video/ogg' }[ext] ?? 'video/mp4';
}

export function isAudioName(name: string): boolean {
  return AUDIO_EXT.test(name);
}
