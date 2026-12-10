// Waveform pour un fichier vidéo/audio local (§5.5, Ajouté 12/09/2026) : le lien blob: d'un
// fichier choisi via le sélecteur de VideoPreview n'existe que dans ce navigateur, donc
// inaccessible au serveur pour la génération par ffmpeg (apps/server/src/routes/waveform.ts).
// Le format produit ({ sampleRateHz, bucketMs, durationMs, peaks }) reste identique à celui de
// la route serveur pour que WaveformTimeline les affiche de façon interchangeable.
//
// **Décodage par flux via mediabunny/WebCodecs (Ajouté 15/09/2026, sur demande : « Pour le
// souci de la vidéo chargé localement de plus de 2go pour contourner la limite matérielle, on
// pourrait utiliser mediabunny ou WebCodecs dès lors que la vidéo est éprouvante à charger »)**,
// chemin principal désormais (`computeLocalWaveformStreaming`) quand le navigateur le permet.
// L'ancienne approche (`computeLocalWaveformLegacy`, conservée ci-dessous intacte comme repli)
// chargeait le fichier ENTIER en mémoire (`file.arrayBuffer()`) puis décodait la piste audio
// ENTIÈRE d'un coup (`AudioContext.decodeAudioData`) en un seul `AudioBuffer` — un plafond dur à
// 2 Gio avait dû être ajouté (voir plus bas) pour éviter un plantage de l'onglet sur les très
// gros fichiers, plafond purement défensif plutôt qu'une vraie limite technique contournable.
// **mediabunny** (paquet npm `mediabunny`, licence MPL-2.0, gratuit et open source — vérifié
// avant intégration : seules des extensions séparées et payantes, non utilisées ici, ajoutent le
// décodage AC-3/DTS, voir plus bas) permet de lire un `File`/`Blob` par PLAGES d'octets
// (`BlobSource`, cache de quelques Mio seulement) plutôt que de le charger intégralement, et de
// piloter l'API navigateur **WebCodecs** (`AudioDecoder`) pour décoder la piste audio MORCEAU PAR
// MORCEAU. `AudioBufferSink.buffers()` (API de haut niveau de mediabunny, au-dessus de
// `AudioDecoder`) fournit directement un flux asynchrone d'`AudioBuffer` (Web Audio API,
// directement réutilisables par le même calcul de pics par tranche que l'ancien code) au lieu
// d'un seul `AudioBuffer` géant — la mémoire utilisée reste alors bornée par la taille d'un
// morceau plutôt que par la durée totale de la vidéo, ce qui lève en pratique le plafond de
// 2 Gio pour tous les codecs pris en charge (voir la limite de codec ci-dessous, inchangée).
// Une fois les pics d'un morceau calculés, celui-ci n'est plus référencé et peut être libéré par
// le ramasse-miettes — jamais toute la piste décodée en mémoire à la fois.
//
// **Limite de codec assumée, INCHANGÉE par ce changement** (documentée 15/09/2026, en réponse à
// "Bug du waveform : Prises en charge des formats E-AC-3, AC-3, PCM, OPUS, DTS MASTER AUDIO...")
// : WebCodecs `AudioDecoder` ne décode, comme `decodeAudioData`, que ce que le navigateur sait
// décoder nativement en logiciel (typiquement AAC/MP3/Opus/Vorbis/FLAC/PCM) — AC-3, E-AC-3 et
// DTS/DTS-HD Master Audio n'y sont PAS pris en charge nativement, ni par `decodeAudioData` ni par
// WebCodecs, dans AUCUN navigateur grand public (même cause : ce sont des codecs propriétaires
// sous licence, qu'aucun navigateur n'embarque de décodeur logiciel pour eux). mediabunny
// documente elle-même cette limite et propose des extensions séparées ET PAYANTES
// (`@mediabunny/ac3`, `@mediabunny/dts`) pour la combler — délibérément NON utilisées ici (sur
// demande explicite : « Si mediabunny a des fonctionnalités payantes on ne le prendra pas » —
// seul le paquet `mediabunny` de base, gratuit, est une dépendance de ce projet). Un fichier
// E-AC-3/AC-3/DTS local continue donc d'échouer avec le même message traduit dédié
// qu'auparavant (`waveform.error.localCodecUnsupported`, détecté ici via
// `InputAudioTrack.canDecode()` plutôt que par un `catch` générique), simplement sans jamais
// remonter jusqu'au plafond de taille de fichier : le contournement reste d'ouvrir la vidéo
// depuis Kumolys (§5.3) pour bénéficier du pipeline ffmpeg côté serveur, qui décode ces formats
// nativement.
//
// **Repli navigateur sans WebCodecs (`computeLocalWaveformLegacy`)** : `AudioDecoder` (WebCodecs)
// n'est pas universellement disponible (navigateurs plus anciens) — détecté via
// `typeof AudioDecoder !== 'undefined'`. Dans ce cas, comportement STRICTEMENT INCHANGÉ par
// rapport à avant ce correctif : chargement intégral en mémoire, plafond `MAX_LOCAL_WAVEFORM_BYTES`
// à 2 Gio, mêmes messages d'erreur — voir le commentaire d'origine conservé sur cette fonction.

import { Input, ALL_FORMATS, BlobSource, AudioBufferSink } from 'mediabunny';
import { t } from './i18n';

// Voir le commentaire d'en-tête : seuil au-delà duquel le chemin de repli (navigateur sans
// WebCodecs) renonce d'emblée plutôt que de risquer un plantage de l'onglet en essayant de tout
// charger en mémoire. Choisi large (2 Gio) pour ne gêner aucun cas raisonnable, tout en restant
// sous ce qui a de bonnes chances de tenir dans un onglet de navigateur classique. Ne s'applique
// plus au chemin principal (mediabunny/WebCodecs), qui ne charge jamais le fichier entier en
// mémoire d'un coup.
const MAX_LOCAL_WAVEFORM_BYTES = 2 * 1024 * 1024 * 1024;

export interface WaveformData {
  sampleRateHz: number;
  bucketMs: number;
  durationMs: number;
  /** Paires [min0, max0, min1, max1, ...] normalisées dans [-1, 1], une paire par tranche de `bucketMs`. */
  peaks: number[];
}

const BUCKET_MS = 50;

export async function computeLocalWaveform(file: File): Promise<WaveformData> {
  // WebCodecs (`AudioDecoder`) disponible : décodage par flux (mediabunny), sans plafond de
  // taille de fichier — voir le commentaire d'en-tête. Sinon, repli sur l'ancienne approche
  // (chargement intégral, plafond 2 Gio), comportement inchangé pour ces navigateurs.
  if (typeof AudioDecoder !== 'undefined') {
    return computeLocalWaveformStreaming(file);
  }
  return computeLocalWaveformLegacy(file);
}

/** Calcule les pics [min, max] d'une tranche de `bucketMs`, à partir d'échantillons mono
 *  (moyenne des canaux, comme `-ac 1` côté ffmpeg) fournis progressivement — utilisé par
 *  `computeLocalWaveformStreaming` pour que les tranches puissent tenir sur plusieurs morceaux
 *  d'`AudioBuffer` successifs sans jamais recalculer depuis le début. */
class BucketAccumulator {
  private readonly samplesPerBucket: number;
  private min = 1;
  private max = -1;
  private count = 0;
  readonly peaks: number[] = [];

  constructor(sampleRateHz: number, bucketMs: number) {
    this.samplesPerBucket = Math.max(1, Math.round((sampleRateHz * bucketMs) / 1000));
  }

  push(sample: number): void {
    if (sample < this.min) this.min = sample;
    if (sample > this.max) this.max = sample;
    this.count++;
    if (this.count >= this.samplesPerBucket) this.flush();
  }

  /** Termine la tranche en cours (pleine ou partielle, ex. la toute dernière en fin de piste) et
   *  l'ajoute à `peaks` — sans effet si aucun échantillon n'a été poussé depuis le dernier appel. */
  flush(): void {
    if (this.count === 0) return;
    this.peaks.push(Number(this.min.toFixed(3)), Number(this.max.toFixed(3)));
    this.min = 1;
    this.max = -1;
    this.count = 0;
  }
}

async function computeLocalWaveformStreaming(file: File): Promise<WaveformData> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    let audioTrack;
    try {
      audioTrack = await input.getPrimaryAudioTrack();
    } catch (err) {
      // Conteneur non reconnu par mediabunny, fichier corrompu, etc. — voir
      // `waveform.error.localReadFailed`.
      console.error('[localWaveform] Échec de la lecture du conteneur (mediabunny) :', err);
      throw new Error(t('waveform.error.localReadFailed'), { cause: err });
    }
    if (!audioTrack) {
      throw new Error(t('waveform.error.localNoAudioTrack'));
    }

    // `canDecode()` interroge `AudioDecoder.isConfigSupported` en interne (voir le commentaire
    // d'en-tête : même limite de codec qu'avant, AC-3/E-AC-3/DTS non pris en charge nativement
    // ici non plus) — vérifié explicitement plutôt que de laisser échouer le décodage au premier
    // morceau, pour un message d'erreur immédiat et clair.
    let canDecode: boolean;
    try {
      canDecode = await audioTrack.canDecode();
    } catch {
      canDecode = false;
    }
    if (!canDecode) {
      throw new Error(t('waveform.error.localCodecUnsupported'));
    }

    const sink = new AudioBufferSink(audioTrack);
    const bucket = new BucketAccumulator(audioTrack.sampleRate, BUCKET_MS);
    let durationMs = 0;

    try {
      for await (const { buffer, timestamp, duration } of sink.buffers()) {
        const channelCount = buffer.numberOfChannels;
        const channels: Float32Array[] = [];
        for (let c = 0; c < channelCount; c++) channels.push(buffer.getChannelData(c));
        const totalSamples = buffer.length;
        for (let s = 0; s < totalSamples; s++) {
          let sample = 0;
          for (let c = 0; c < channelCount; c++) sample += channels[c][s];
          bucket.push(sample / channelCount);
        }
        durationMs = (timestamp + duration) * 1000;
      }
    } catch (err) {
      console.error('[localWaveform] Échec du décodage par flux (mediabunny/WebCodecs) :', err);
      throw new Error(t('waveform.error.localReadFailed'), { cause: err });
    }
    // Dernière tranche, potentiellement partielle (fin de piste) — sans ce dernier appel elle
    // serait silencieusement perdue (voir BucketAccumulator.push, qui ne la clôt que lorsqu'elle
    // est pleine).
    bucket.flush();

    return {
      sampleRateHz: audioTrack.sampleRate,
      bucketMs: BUCKET_MS,
      durationMs,
      peaks: bucket.peaks,
    };
  } finally {
    input.dispose();
  }
}

// --- Repli sans WebCodecs : code d'origine, INTENTIONNELLEMENT INCHANGÉ (voir le commentaire
// d'en-tête) — même garde-fou de taille, mêmes messages d'erreur.
//
// Garde-fou taille de fichier (Ajouté 15/09/2026, en réponse à un retour utilisateur : vidéo
// locale de 2h en E-AC-3, ni son ni waveform) : avant ce correctif, `computeLocalWaveform`
// appelait `file.arrayBuffer()` sur le fichier entier — pour une vidéo de plusieurs heures
// (typiquement un remux volumineux, plusieurs Go), cette lecture pouvait à elle seule geler ou
// faire planter l'onglet AVANT même d'atteindre la vérification de codec ci-dessous, ce qui
// explique une « absence de waveform » sans aucun message d'erreur visible (le plantage empêche
// le bloc try/catch de s'exécuter). Le décodage PCM lui-même (`AudioBuffer`, indépendant de la
// taille du conteneur) coûte aussi une mémoire proportionnelle à la durée : ~2,7 Go rien que
// pour 2h de stéréo 48kHz. `MAX_LOCAL_WAVEFORM_BYTES` fait donc échouer rapidement et proprement
// (message traduit dédié) plutôt que de risquer ce plantage silencieux, sur la seule heuristique
// disponible ici sans lire l'en-tête du conteneur : la taille du fichier source.
async function computeLocalWaveformLegacy(file: File): Promise<WaveformData> {
  const AudioContextCtor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) {
    throw new Error(
      'Web Audio API indisponible dans ce navigateur : impossible de générer la waveform.',
    );
  }

  if (file.size > MAX_LOCAL_WAVEFORM_BYTES) {
    throw new Error(
      t('waveform.error.localFileTooLarge', { sizeMb: Math.round(file.size / (1024 * 1024)) }),
    );
  }

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    // Le garde-fou sur `file.size` ci-dessus couvre l'immense majorité des cas, mais la limite
    // réelle d'allocation dépend aussi de la mémoire disponible au moment précis de l'appel
    // (autres onglets, extensions...) — filet de sécurité supplémentaire plutôt qu'un plantage
    // non attrapé ou une exception brute du navigateur peu parlante.
    throw new Error(
      t('waveform.error.localFileTooLarge', { sizeMb: Math.round(file.size / (1024 * 1024)) }),
    );
  }
  const audioCtx = new AudioContextCtor();
  try {
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    } catch {
      // Voir le commentaire d'en-tête de ce fichier : ce rejet est, dans l'immense majorité des
      // cas, un codec audio non pris en charge par le navigateur (AC-3/E-AC-3/DTS...) plutôt
      // qu'un fichier corrompu — message traduit dédié plutôt que l'exception générique du
      // navigateur (ex. "Unable to decode audio data" sous Chrome), peu parlante pour l'utilisateur.
      throw new Error(t('waveform.error.localCodecUnsupported'));
    }
    const sampleRateHz = audioBuffer.sampleRate;
    const channelCount = audioBuffer.numberOfChannels;
    const totalSamples = audioBuffer.length;
    const channels: Float32Array[] = [];
    for (let c = 0; c < channelCount; c++) channels.push(audioBuffer.getChannelData(c));

    const samplesPerBucket = Math.max(1, Math.round((sampleRateHz * BUCKET_MS) / 1000));
    const peaks: number[] = [];
    for (let i = 0; i < totalSamples; i += samplesPerBucket) {
      let min = 1;
      let max = -1;
      const end = Math.min(totalSamples, i + samplesPerBucket);
      for (let s = i; s < end; s++) {
        // Sous-échantillonnage mono par moyenne des canaux, comme `-ac 1` côté ffmpeg.
        let sample = 0;
        for (let c = 0; c < channelCount; c++) sample += channels[c][s];
        sample /= channelCount;
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }
      if (end > i) {
        peaks.push(Number(min.toFixed(3)), Number(max.toFixed(3)));
      }
    }

    const durationMs = (totalSamples / sampleRateHz) * 1000;
    return { sampleRateHz, bucketMs: BUCKET_MS, durationMs, peaks };
  } finally {
    void audioCtx.close();
  }
}
