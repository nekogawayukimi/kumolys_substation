import type * as Y from 'yjs';
import { apiFetch } from '../ui/lib/http';
import { LOCAL, metaMap } from '../projectDoc';
import { decodePeaks, encodePeaks, type Peaks } from './peaks';

/** Clé du document partagé qui annonce une nouvelle forme d'onde aux autres. */
const META_KEY = 'waveformKey';

/** Forme d'onde déjà partagée pour ce fichier, avec l'empreinte de sa vidéo. */
export async function fetchSharedPeaks(
  fileId: number,
): Promise<{ key: string; peaks: Peaks } | null> {
  const res = await apiFetch(`/api/waveforms/${fileId}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Forme d’onde partagée illisible (${res.status}).`);
  const key = decodeURIComponent(res.headers.get('X-Media-Key') ?? '');
  return { key, peaks: decodePeaks(await res.arrayBuffer()) };
}

/** Envoie la forme d'onde calculée ici et prévient les autres personnes du fichier. */
export async function sharePeaks(
  doc: Y.Doc,
  fileId: number,
  key: string,
  peaks: Peaks,
): Promise<void> {
  const res = await apiFetch(`/api/waveforms/${fileId}?key=${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: new Blob([encodePeaks(peaks)]),
  });
  if (!res.ok) return;
  doc.transact(() => metaMap(doc).set(META_KEY, `${key}#${Date.now()}`), LOCAL);
}

/** Appelle `onChange` quand quelqu'un partage une nouvelle forme d'onde. */
export function watchSharedPeaks(doc: Y.Doc, onChange: () => void): () => void {
  const meta = metaMap(doc);
  const handler = (e: Y.YMapEvent<unknown>) => {
    if (e.keysChanged.has(META_KEY) && !e.transaction.local) onChange();
  };
  meta.observe(handler);
  return () => meta.unobserve(handler);
}
