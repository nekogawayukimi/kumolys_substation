import { ALL_FORMATS, EncodedPacketSink, Input } from 'mediabunny';
import { mediaSource, type MediaInput } from './media';

/** Plafond : au-delà, c'est un flux tout en images clés, inutile à afficher. */
const MAX_KEYFRAMES = 50_000;

/**
 * Images clés de la piste vidéo, lues dans l'index du conteneur (sans décoder ni télécharger
 * les images) : fonctionne aussi pour une vidéo de Kumolys lue par morceaux.
 */
export async function extractKeyframesMs(media: MediaInput): Promise<number[]> {
  const input = new Input({ formats: ALL_FORMATS, source: mediaSource(media) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    const sink = new EncodedPacketSink(track);
    const out: number[] = [];
    let packet = await sink.getKeyPacket(0, { metadataOnly: true });
    while (packet && out.length < MAX_KEYFRAMES) {
      out.push(Math.round(packet.timestamp * 1000));
      packet = await sink.getNextKeyPacket(packet, { metadataOnly: true });
    }
    return out;
  } catch {
    return [];
  } finally {
    input.dispose();
  }
}
