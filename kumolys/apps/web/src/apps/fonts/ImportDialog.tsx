import { useMemo, useState } from 'react';
import type { FontAnalysisItem, FontImportAction, FontsListResponse } from '@kumolys/shared';
import { useT } from '../../i18n';
import { FilePickerDialog } from '../files/FilePickerDialog';
import { isFontName, LicenceBadge } from './badges';
import {
  addedIndices,
  cancelImport,
  categoryOf,
  closeImportDialog,
  commitImport,
  kumolysSource,
  openImport,
  setImport,
  useImportJob,
  type ImportCategory,
} from './importJob';

type Tab = 'all' | ImportCategory | 'check';

interface Row {
  family: string;
  items: FontAnalysisItem[];
}

/**
 * Fenêtre d'import de Kumolys Fonts : une ligne par famille (dépliable), tri d'avance
 * (nouvelles, nouvelles versions, déjà présentes, illisibles), une seule case de licence,
 * destination et collection. L'import continue si on la ferme.
 */
export function ImportDialog({
  library,
  picker = false,
}: {
  library: FontsListResponse;
  /** Ouvrir d'abord le sélecteur de Fichiers. */
  picker?: boolean;
}) {
  const { t } = useT();
  const job = useImportJob();
  const [picking, setPicking] = useState(picker);
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());

  const fonts = job.items.filter((i) => i.font);
  const count = (c: ImportCategory) => job.items.filter((i) => categoryOf(i) === c).length;
  const toCheck = (i: FontAnalysisItem) => !!i.font && i.font.licence !== 'libre';
  const action = (i: FontAnalysisItem): FontImportAction => job.actions[i.index] ?? 'add';
  const adding = addedIndices(job);
  const sharing = job.target.kind !== 'user';
  const unfree = job.items.filter(
    (i) => i.font && i.font.licence !== 'libre' && action(i) !== 'skip',
  );
  const shareable = library.settings.allowUnfreeShare
    ? unfree.filter((i) => i.font!.licence !== 'restreinte')
    : [];
  const restricted = unfree.filter((i) => i.font!.licence === 'restreinte');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, Row>();
    for (const it of job.items) {
      if (tab === 'check' ? !toCheck(it) : tab !== 'all' && categoryOf(it) !== tab) continue;
      const name = it.font?.family ?? it.fileName;
      if (q && !`${name} ${it.fileName}`.toLowerCase().includes(q)) continue;
      const k = name.toLowerCase();
      const r = map.get(k) ?? { family: name, items: [] };
      r.items.push(it);
      map.set(k, r);
    }
    return [...map.values()].sort((a, b) => a.family.localeCompare(b.family));
  }, [job.items, tab, query]);

  const setActions = (items: FontAnalysisItem[], a: FontImportAction) =>
    setImport({
      actions: { ...job.actions, ...Object.fromEntries(items.map((i) => [i.index, a])) },
    });

  const summary = (r: Row): string => {
    const cats = r.items.map(categoryOf);
    const n = (c: ImportCategory) => cats.filter((x) => x === c).length;
    const parts: string[] = [];
    if (n('new'))
      parts.push(n('new') > 1 ? t('{n} nouvelles', { n: String(n('new')) }) : t('Nouvelle'));
    if (n('newer'))
      parts.push(
        n('newer') > 1
          ? t('{n} nouvelles versions', { n: String(n('newer')) })
          : t('Nouvelle version'),
      );
    if (n('present'))
      parts.push(
        n('present') > 1
          ? t('{n} déjà présentes', { n: String(n('present')) })
          : t('Déjà présente'),
      );
    if (n('bad')) parts.push(t('Illisible'));
    return parts.join(' · ');
  };

  const verdict = (it: FontAnalysisItem) => {
    if (!it.font) return <span className="kfont-bad">{it.error}</span>;
    const d = it.duplicateOf;
    if (d)
      return (
        <label className="kfont-dup">
          {categoryOf(it) === 'newer'
            ? t('{new} remplace {old}', { new: it.font.version, old: d.version ?? '?' })
            : d.source === 'builtin'
              ? t('Déjà fournie par Kumolys :')
              : t('Déjà présente :')}{' '}
          <select
            value={action(it)}
            onChange={(e) => setActions([it], e.target.value as FontImportAction)}
          >
            <option value="skip">{t('ignorer')}</option>
            {d.source !== 'builtin' && <option value="replace">{t('remplacer')}</option>}
            <option value="keep-both">{t('garder les deux')}</option>
          </select>
        </label>
      );
    if (!sharing || it.font.licence === 'libre') return sharing ? t('Partageable') : t('Nouvelle');
    if (it.font.licence === 'restreinte')
      return (
        <span className="kfont-bad">{t('Pour moi seul (la police interdit le partage)')}</span>
      );
    return <span className="kfont-warn-text">{t('Pour moi seul, sauf confirmation')}</span>;
  };

  if (picking)
    return (
      <FilePickerDialog
        mode="files"
        title={t('Importer des polices depuis Fichiers')}
        pickLabel={t('Importer')}
        rememberKey="import-fonts"
        accept={(e) => isFontName(e.name)}
        acceptLabel={t('Polices (.ttf, .otf, .ttc, .woff, .woff2) et archives .zip')}
        onClose={() => (job.sources.length ? setPicking(false) : cancelImport())}
        onPick={({ entries }) => {
          setPicking(false);
          openImport(
            entries.map((e) => kumolysSource({ space: e.space, path: e.path, name: e.name })),
          );
        }}
      />
    );

  const chip = (k: Tab, label: string, n: number) => (
    <button
      key={k}
      type="button"
      className={`kfont-chip${tab === k ? ' is-on' : ''}`}
      onClick={() => setTab(k)}
    >
      {label} · {n}
    </button>
  );

  return (
    <div className="kfont-modal" role="dialog" aria-modal="true">
      <div className="kfont-modal-card kfont-import">
        <h2>
          {job.reading
            ? t('Lecture des polices… ({done} sur {total})', {
                done: String(job.reading.done),
                total: String(job.reading.total),
              })
            : fonts.length > 1
              ? t('Importer {n} polices', { n: String(fonts.length) })
              : t('Importer {n} police', { n: String(fonts.length) })}
          {job.sources.length > 0 && (
            <small>
              {' '}
              ·{' '}
              {job.sources.length > 1
                ? t('{n} fichiers', { n: String(job.sources.length) })
                : t('{n} fichier', { n: String(job.sources.length) })}
            </small>
          )}
        </h2>
        {job.reading && (
          <div className="kfont-prog">
            <i style={{ width: `${(100 * job.reading.done) / Math.max(1, job.reading.total)}%` }} />
          </div>
        )}
        <div className="kfont-tiles">
          <div className="kfont-tile">
            <b>{count('new')}</b>
            <span>{t('nouvelles')}</span>
          </div>
          <div className="kfont-tile">
            <b>{count('newer')}</b>
            <span>{t('nouvelles versions')}</span>
          </div>
          <div className="kfont-tile is-dim">
            <b>{count('present')}</b>
            <span>{t('déjà présentes, ignorées')}</span>
          </div>
          <div className={`kfont-tile${count('bad') ? ' is-bad' : ''}`}>
            <b>{count('bad')}</b>
            <span>{t('illisibles')}</span>
          </div>
        </div>
        <div className="kfont-import-filters">
          {chip('all', t('Toutes'), job.items.length)}
          {chip('new', t('Nouvelles'), count('new'))}
          {chip('newer', t('Nouvelles versions'), count('newer'))}
          {chip('present', t('Déjà présentes'), count('present'))}
          {chip('check', t('Licence à vérifier'), job.items.filter(toCheck).length)}
          {chip('bad', t('Illisibles'), count('bad'))}
          <input
            className="kfont-input"
            type="search"
            placeholder={t('Filtrer')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="kfont-import-list">
          <table className="kfont-table kfont-table--compact">
            <thead>
              <tr>
                <th />
                <th>{t('Famille')}</th>
                <th>{t('Styles')}</th>
                <th>{t('Licence')}</th>
                <th>{t('Résultat')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 400).map((r) => {
                const fontsOf = r.items.filter((i) => i.font);
                const on = fontsOf.some((i) => action(i) !== 'skip');
                const expanded = open.has(r.family);
                const first = fontsOf[0];
                return [
                  <tr key={r.family} className={on || !first ? '' : 'is-off'}>
                    <td>
                      <input
                        type="checkbox"
                        disabled={!first}
                        checked={on}
                        aria-label={r.family}
                        onChange={(e) => setActions(fontsOf, e.target.checked ? 'add' : 'skip')}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="kfont-disclose"
                        aria-expanded={expanded}
                        onClick={() =>
                          setOpen((o) => {
                            const n = new Set(o);
                            if (n.has(r.family)) n.delete(r.family);
                            else n.add(r.family);
                            return n;
                          })
                        }
                      >
                        {expanded ? '▾' : '▸'}
                      </button>{' '}
                      <b className={first ? '' : 'kfont-bad'}>{r.family}</b>
                    </td>
                    <td>{fontsOf.length || '—'}</td>
                    <td>{first ? <LicenceBadge font={first.font!} /> : '—'}</td>
                    <td>
                      {first ? summary(r) : <span className="kfont-bad">{r.items[0]!.error}</span>}
                    </td>
                  </tr>,
                  ...(expanded
                    ? r.items.map((it) => (
                        <tr key={`${r.family}-${it.index}`} className="kfont-subrow">
                          <td />
                          <td>
                            {it.font ? it.font.subfamily : ''} <small>{it.fileName}</small>
                          </td>
                          <td />
                          <td />
                          <td>{verdict(it)}</td>
                        </tr>
                      ))
                    : []),
                ];
              })}
              {rows.length > 400 && (
                <tr>
                  <td colSpan={5} className="kfont-more">
                    {t('+ {n} autres familles : filtrez pour les voir.', {
                      n: String(rows.length - 400),
                    })}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="kfont-import-bottom">
          <label className="kfont-import-target">
            <span>{t('Ajouter à')}</span>
            <select
              value={job.target.kind === 'group' ? `group:${job.target.groupId}` : job.target.kind}
              onChange={(e) => {
                const v = e.target.value;
                setImport({
                  target:
                    v === 'user' || v === 'instance'
                      ? { kind: v }
                      : { kind: 'group', groupId: Number(v.slice(6)) },
                });
              }}
            >
              <option value="user">{t('Mes polices')}</option>
              {library.groups.map((g) => (
                <option key={g.id} value={`group:${g.id}`}>
                  {t('Groupe {name}', { name: g.name })}
                </option>
              ))}
              <option value="instance" disabled={!library.canManageInstance}>
                {t('Toute l’instance (administrateurs)')}
              </option>
            </select>
          </label>
          <label className="kfont-import-target">
            <span>{t('Collection')}</span>
            <select
              value={job.collectionId}
              onChange={(e) => setImport({ collectionId: Number(e.target.value) })}
            >
              <option value={0}>{t('Aucune')}</option>
              {library.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.favorites ? t('Favorites') : c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {sharing && unfree.length > 0 && (
          <div className="kfont-warn">
            {shareable.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={job.shareAll}
                  onChange={(e) => setImport({ shareAll: e.target.checked })}
                />
                {shareable.length > 1
                  ? t(
                      'J’ai le droit de partager ces {n} polices (licence d’entreprise, accord de l’éditeur…).',
                      { n: String(shareable.length) },
                    )
                  : t(
                      'J’ai le droit de partager « {name} » (licence d’entreprise, accord de l’éditeur…).',
                      { name: shareable[0]!.font!.fullName },
                    )}
              </label>
            )}
            {!job.shareAll && shareable.length > 0 && (
              <p>
                {t(
                  'Sans cette case, elles iront dans Mes polices et resteront visibles de vous seul.',
                )}
              </p>
            )}
            {restricted.length > 0 && (
              <p className="kfont-bad">
                {restricted.length > 1
                  ? t(
                      '{n} polices interdisent le partage dans leurs droits d’intégration : elles iront dans Mes polices.',
                      { n: String(restricted.length) },
                    )
                  : t(
                      '« {name} » interdit le partage dans ses droits d’intégration : elle ira dans Mes polices.',
                      { name: restricted[0]!.font!.fullName },
                    )}
              </p>
            )}
          </div>
        )}
        {job.error && <p className="kfont-error">{job.error}</p>}
        <div className="kfont-modal-actions">
          <span className="kfont-hint">
            {t('Glissez d’autres fichiers ici ·')}{' '}
            <button type="button" className="kfont-link" onClick={() => setPicking(true)}>
              {t('Depuis Fichiers…')}
            </button>
          </span>
          <button type="button" className="kfont-btn" onClick={() => cancelImport()}>
            {t('Annuler')}
          </button>
          {job.reading && (
            <button type="button" className="kfont-btn" onClick={() => closeImportDialog()}>
              {t('Continuer en arrière-plan')}
            </button>
          )}
          <button
            type="button"
            className="kfont-btn kfont-btn--primary"
            disabled={!!job.reading || !job.token || adding.length === 0}
            onClick={() => void commitImport(library.settings.allowUnfreeShare)}
          >
            {adding.length > 1
              ? t('Importer {n} polices', { n: String(adding.length) })
              : t('Importer')}
          </button>
        </div>
      </div>
    </div>
  );
}
