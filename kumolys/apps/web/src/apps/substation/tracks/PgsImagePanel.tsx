import type { SubtitleLine } from '@kumolys/subtitle-core';
import { useT } from '../../../i18n';
import { PgsImage } from './PgsDialog';
import { needsCheck, usePgsStore } from './pgsImport';
import './tracks.css';

/**
 * Panneau « Image d'origine (PGS) » : l'image du sous-titre de la ligne sélectionnée, pour
 * comparer avec le texte lu, et le passage d'une ligne à vérifier à l'autre.
 */
export function PgsImagePanel({
  lines,
  selectedLineIds,
  onSelect,
}: {
  lines: SubtitleLine[];
  selectedLineIds: string[];
  onSelect: (id: string) => void;
}) {
  const { t } = useT();
  const session = usePgsStore((s) => s.session);
  if (!session)
    return <div className="sst-panel sst-muted">{t('Aucun sous-titre PGS ouvert.')}</div>;
  const current = lines.find((l) => l.id === selectedLineIds[0]);
  const link = current ? session.lines[current.id] : undefined;
  const cue = link ? session.cues[link.cue] : undefined;
  const toCheck = lines.filter((l) => needsCheck(session, l));
  const at = current ? lines.indexOf(current) : -1;
  const next = toCheck.find((l) => lines.indexOf(l) > at) ?? toCheck[0];
  const prev = [...toCheck].reverse().find((l) => lines.indexOf(l) < at) ?? toCheck.at(-1);
  return (
    <div className="sst-panel">
      {cue ? (
        <>
          <PgsImage cue={cue} className="sst-pgsimg--panel" />
          <div className="sst-panel-text">
            {current?.text
              .replace(/\{[^}]*\}/g, '')
              .split('\\N')
              .map((l, i) => (
                <div key={i}>{l}</div>
              ))}
          </div>
          <p className="sst-muted">
            {t('Ligne {n} · image {i}', { n: current?.index ?? '', i: (link?.cue ?? 0) + 1 })}
            {link?.confidence !== null && link?.confidence !== undefined
              ? ` · ${t('sûr à {p} %', { p: Math.round(link.confidence * 100) })}`
              : ''}
          </p>
        </>
      ) : (
        <p className="sst-muted">{t('Sélectionnez une ligne issue du PGS pour voir son image.')}</p>
      )}
      {session.flagUncertain && (
        <div className="sst-panel-nav">
          <span className="sst-muted">
            {toCheck.length === 1
              ? t('1 ligne à vérifier')
              : t('{n} lignes à vérifier', { n: toCheck.length })}
          </span>
          <button type="button" disabled={!prev} onClick={() => prev && onSelect(prev.id)}>
            {t('◀ Précédente')}
          </button>
          <button type="button" disabled={!next} onClick={() => next && onSelect(next.id)}>
            {t('Suivante ▶')}
          </button>
        </div>
      )}
    </div>
  );
}
