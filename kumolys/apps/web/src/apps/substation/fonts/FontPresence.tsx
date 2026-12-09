import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { SubtitleProject } from '@kumolys/subtitle-core';
import { fontsApi } from '../../../api';
import { useFontLibrary } from '../../../fonts/library';
import { useT } from '../../../i18n';
import { ShareDialog } from '../../fonts/ShareDialog';
import { SubstationContext } from '../SubstationContext';
import { findFace, substituteFor, type CatalogFace } from './catalog';
import { useFontCatalog } from './localFonts';
import { requestedFamilies } from './used';
import '../../fonts/fonts.css';
import './substation-fonts.css';

interface Peer {
  clientId: number;
  name: string;
  missing: string[];
}

/**
 * Co-édition : chacun voit la vidéo avec SES polices. Chaque éditeur annonce les polices du
 * script qu'il n'a pas ; celui qui les a dans Mes polices (ou sur son ordinateur) est
 * prévenu et peut les partager avec un groupe. Une police personnelle n'est jamais envoyée.
 */
export function FontPresence({ project }: { project: SubtitleProject | null }) {
  const { t } = useT();
  const env = useContext(SubstationContext);
  const awareness = env?.session.awareness;
  const { catalog, ready } = useFontCatalog(project?.fonts);
  const { data: library } = useFontLibrary();
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState<CatalogFace | null>(null);

  const families = useMemo(() => (project ? requestedFamilies(project) : []), [project]);
  const mine = useMemo(() => {
    const map = new Map<string, CatalogFace | undefined>();
    for (const f of families) map.set(f.toLowerCase(), findFace(catalog, f, false, false));
    return map;
  }, [families, catalog]);
  const myMissing = useMemo(
    () => families.filter((f) => !mine.get(f.toLowerCase())).sort(),
    [families, mine],
  );

  // Usage des familles (colonne « Usage » de Kumolys Fonts) : envoyé quelques secondes
  // après le dernier changement, pour les fichiers de l'instance seulement.
  const usageKey = families
    .map((f) => f.toLowerCase())
    .sort()
    .join('|');
  const fileId = env?.fileId ?? 0;
  const fileName = env?.file.name ?? '';
  const local = env?.file.space === 'local';
  useEffect(() => {
    if (!fileId || local || !project) return;
    const timer = window.setTimeout(() => {
      fontsApi.reportUsage(`file:${fileId}`, fileName, families).catch(() => undefined);
    }, 5000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, local, usageKey]);

  const key = myMissing.join('|');
  useEffect(() => {
    if (!awareness || !ready) return;
    awareness.setLocalStateField('fontsMissing', myMissing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awareness, ready, key]);

  const peersKey = useSyncExternalStore(
    (notify) => {
      if (!awareness) return () => undefined;
      awareness.on('change', notify);
      return () => awareness.off('change', notify);
    },
    () => {
      if (!awareness) return '';
      const out: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId === awareness.clientID) return;
        const s = state as { user?: { name?: string }; fontsMissing?: unknown };
        if (Array.isArray(s.fontsMissing) && s.fontsMissing.length)
          out.push({
            clientId,
            name: s.user?.name ?? '?',
            missing: s.fontsMissing.filter((x): x is string => typeof x === 'string'),
          });
      });
      return JSON.stringify(out);
    },
  );
  const peers = useMemo(() => (peersKey ? (JSON.parse(peersKey) as Peer[]) : []), [peersKey]);

  // Ce que les autres n'ont pas et que j'ai, moi (police personnelle ou de l'ordinateur).
  const notices = useMemo(() => {
    const out: { id: string; who: string; family: string; face: CatalogFace }[] = [];
    for (const p of peers)
      for (const family of p.missing) {
        const face = mine.get(family.toLowerCase());
        if (!face || (face.origin !== 'user' && face.origin !== 'local')) continue;
        const id = `${p.name}|${family}`;
        if (!dismissed.has(id)) out.push({ id, who: p.name, family, face });
      }
    return out;
  }, [peers, mine, dismissed]);

  if (!notices.length && !sharing) return null;
  const n = notices[0];
  return (
    <>
      {n && (
        <div className="ssf-presence" role="status">
          <span>
            {n.face.origin === 'user'
              ? t(
                  '{who} n’a pas « {name} » (vous l’avez dans Mes polices) : sur sa vidéo, le texte s’affiche en {other}.',
                  {
                    who: n.who,
                    name: n.family,
                    other: substituteFor(n.family),
                  },
                )
              : t(
                  '{who} n’a pas « {name} » (elle vient de votre ordinateur) : sur sa vidéo, le texte s’affiche en {other}.',
                  {
                    who: n.who,
                    name: n.family,
                    other: substituteFor(n.family),
                  },
                )}{' '}
            {n.face.origin === 'user' && library && library.groups.length > 0 && (
              <button type="button" className="ssf-link" onClick={() => setSharing(n.face)}>
                {t('Partager avec un groupe…')}
              </button>
            )}
          </span>
          <button
            type="button"
            className="ssf-presence__close"
            aria-label={t('Fermer')}
            onClick={() => setDismissed((d) => new Set(d).add(n.id))}
          >
            ×
          </button>
        </div>
      )}
      {sharing?.font && library && (
        <div className="theme-app ssf-overlay">
          <ShareDialog
            faces={library.fonts.filter(
              (f) => f.source === 'user' && f.family.toLowerCase() === sharing.family.toLowerCase(),
            )}
            library={library}
            onClose={() => setSharing(null)}
          />
        </div>
      )}
    </>
  );
}
