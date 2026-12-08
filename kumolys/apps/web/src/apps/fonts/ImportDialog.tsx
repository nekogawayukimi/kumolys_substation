import { useEffect, useRef, useState } from 'react';
import type {
  FontAnalysisItem,
  FontImportAction,
  FontsListResponse,
  FontTarget,
} from '@kumolys/shared';
import { filesApi, fontsApi } from '../../api';
import type { WindowFile } from '../../desktop/windows';
import { useT } from '../../i18n';
import { FilePickerDialog } from '../files/FilePickerDialog';
import { isFontName, LicenceBadge } from './badges';

export type ImportSeed =
  | { kind: 'local'; files: File[] }
  | { kind: 'kumolys'; entries: WindowFile[] }
  | { kind: 'picker' };

/** Fichier à envoyer : nom et lecture du contenu. */
interface Source {
  name: string;
  read: () => Promise<Blob>;
}

async function kumolysSource(e: WindowFile): Promise<Blob> {
  const entry = await filesApi.stat(e.space, e.path);
  const res = await fetch(filesApi.contentUrl(entry.id), { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`${e.name} : ${res.status}`);
  return res.blob();
}

/**
 * Import de polices en deux temps : les fichiers sont lus par le serveur (nom, styles,
 * licence, doublons), puis la personne choisit où les ranger avant l'ajout.
 */
export function ImportDialog({
  seed,
  library,
  onClose,
  defaultTarget,
}: {
  seed: ImportSeed;
  library: FontsListResponse;
  /** `added` : nombre de polices ajoutées (0 ou absent : rien). */
  onClose: (added?: number) => void;
  defaultTarget?: FontTarget;
}) {
  const { t } = useT();
  const [picking, setPicking] = useState(seed.kind === 'picker');
  const [sources, setSources] = useState<Source[]>(() =>
    seed.kind === 'local'
      ? seed.files.map((f) => ({ name: f.name, read: () => Promise.resolve(f) }))
      : seed.kind === 'kumolys'
        ? seed.entries.map((e) => ({ name: e.name, read: () => kumolysSource(e) }))
        : [],
  );
  const [token, setToken] = useState('');
  const [items, setItems] = useState<FontAnalysisItem[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<FontTarget>(defaultTarget ?? { kind: 'user' });
  const [confirm, setConfirm] = useState<Set<number>>(new Set());
  const [actions, setActions] = useState<Record<number, FontImportAction>>({});
  const [busy, setBusy] = useState(false);
  const started = useRef(0);

  useEffect(() => {
    if (!sources.length || started.current === sources.length) return;
    const from = started.current;
    started.current = sources.length;
    let cancelled = false;
    void (async () => {
      let tok = token;
      setProgress({ done: from, total: sources.length });
      for (let i = from; i < sources.length && !cancelled; i++) {
        const s = sources[i]!;
        try {
          const r = await fontsApi.analyze(await s.read(), s.name, tok || undefined);
          tok = r.token;
          setToken(r.token);
          setItems((prev) => [...prev, ...r.items]);
          // Doublons : ignorés par défaut.
          setActions((prev) => {
            const next = { ...prev };
            for (const it of r.items) if (it.duplicateOf) next[it.index] = 'skip';
            return next;
          });
        } catch (err) {
          setError(`${s.name} : ${err instanceof Error ? err.message : String(err)}`);
        }
        setProgress({ done: i + 1, total: sources.length });
      }
      setProgress(null);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources]);

  const fonts = items.filter((i) => i.font);
  const unfree = fonts.filter(
    (i) => i.font!.licence !== 'libre' && (actions[i.index] ?? 'add') !== 'skip',
  );
  const sharing = target.kind !== 'user';
  const adding = fonts.filter((i) => (actions[i.index] ?? 'add') !== 'skip').length;

  const commit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fontsApi.commit({
        token,
        target,
        confirmShare: [...confirm],
        actions: Object.entries(actions).map(([index, action]) => ({
          index: Number(index),
          action,
        })),
      });
      onClose(r.added.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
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
        onClose={() => (sources.length ? setPicking(false) : onClose())}
        onPick={({ entries }) => {
          setPicking(false);
          setSources((prev) => [
            ...prev,
            ...entries.map((e) => ({
              name: e.name,
              read: () => kumolysSource({ space: e.space, path: e.path, name: e.name }),
            })),
          ]);
        }}
      />
    );

  return (
    <div className="kfont-modal" role="dialog" aria-modal="true">
      <div className="kfont-modal-card kfont-import">
        <h2>
          {progress
            ? t('Lecture des polices… ({done} sur {total})', {
                done: String(progress.done),
                total: String(progress.total),
              })
            : fonts.length > 1
              ? t('Importer {n} polices', { n: String(fonts.length) })
              : t('Importer {n} police', { n: String(fonts.length) })}
        </h2>
        <div className="kfont-import-list">
          <table className="kfont-table kfont-table--compact">
            <thead>
              <tr>
                <th>{t('Fichier')}</th>
                <th>{t('Famille · style')}</th>
                <th>{t('Licence')}</th>
                <th>{t('Résultat')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.index}>
                  <td>{it.fileName}</td>
                  {it.font ? (
                    <>
                      <td>
                        {it.font.family} · {it.font.subfamily}
                      </td>
                      <td>
                        <LicenceBadge font={it.font} />
                      </td>
                      <td>
                        {it.duplicateOf ? (
                          <label className="kfont-dup">
                            {it.duplicateOf.source === 'builtin'
                              ? t('Déjà fournie par Kumolys :')
                              : t('Déjà présente :')}{' '}
                            <select
                              value={actions[it.index] ?? 'skip'}
                              onChange={(e) =>
                                setActions((a) => ({
                                  ...a,
                                  [it.index]: e.target.value as FontImportAction,
                                }))
                              }
                            >
                              <option value="skip">{t('ignorer')}</option>
                              {it.duplicateOf.source !== 'builtin' && (
                                <option value="replace">{t('remplacer')}</option>
                              )}
                              <option value="keep-both">{t('garder les deux')}</option>
                            </select>
                          </label>
                        ) : it.font.licence === 'libre' || !sharing ? (
                          sharing ? (
                            t('Partageable')
                          ) : (
                            t('Ajoutée')
                          )
                        ) : it.font.licence === 'restreinte' ? (
                          <span className="kfont-bad">
                            {t('Pour moi seul (la police interdit le partage)')}
                          </span>
                        ) : (
                          <span className="kfont-warn-text">
                            {t('Pour moi seul, sauf confirmation')}
                          </span>
                        )}
                      </td>
                    </>
                  ) : (
                    <td colSpan={3} className="kfont-bad">
                      {it.error}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="kfont-import-bottom">
          <fieldset className="kfont-targets">
            <legend>{t('Ajouter à')}</legend>
            <label>
              <input
                type="radio"
                checked={target.kind === 'user'}
                onChange={() => setTarget({ kind: 'user' })}
              />
              {t('Mes polices')}
            </label>
            {library.groups.map((g) => (
              <label key={g.id}>
                <input
                  type="radio"
                  checked={target.kind === 'group' && target.groupId === g.id}
                  onChange={() => setTarget({ kind: 'group', groupId: g.id })}
                />
                {t('Groupe {name}', { name: g.name })}
              </label>
            ))}
            <label className={library.canManageInstance ? '' : 'is-off'}>
              <input
                type="radio"
                disabled={!library.canManageInstance}
                checked={target.kind === 'instance'}
                onChange={() => setTarget({ kind: 'instance' })}
              />
              {t('Toute l’instance (administrateurs)')}
            </label>
          </fieldset>
          {sharing && unfree.length > 0 && (
            <div className="kfont-warn">
              <p>
                {unfree.length > 1
                  ? t(
                      '{n} polices sans licence libre : elles iront dans Mes polices et resteront visibles de vous seul.',
                      { n: String(unfree.length) },
                    )
                  : t(
                      '1 police sans licence libre : elle ira dans Mes polices et restera visible de vous seul.',
                    )}
              </p>
              {library.settings.allowUnfreeShare &&
                unfree
                  .filter((i) => i.font!.licence !== 'restreinte')
                  .map((i) => (
                    <label key={i.index}>
                      <input
                        type="checkbox"
                        checked={confirm.has(i.index)}
                        onChange={(e) =>
                          setConfirm((c) => {
                            const n = new Set(c);
                            if (e.target.checked) n.add(i.index);
                            else n.delete(i.index);
                            return n;
                          })
                        }
                      />
                      {t(
                        'J’ai le droit de partager « {name} » (licence d’entreprise, accord de l’éditeur…).',
                        {
                          name: i.font!.fullName,
                        },
                      )}
                    </label>
                  ))}
              {unfree
                .filter((i) => i.font!.licence === 'restreinte')
                .map((i) => (
                  <p key={i.index} className="kfont-bad">
                    {t(
                      '« {name} » interdit le partage dans ses droits d’intégration : elle ne peut pas être partagée.',
                      {
                        name: i.font!.fullName,
                      },
                    )}
                  </p>
                ))}
            </div>
          )}
        </div>
        {error && <p className="kfont-error">{error}</p>}
        <div className="kfont-modal-actions">
          <span className="kfont-hint">
            {t('Glissez d’autres fichiers ici ·')}{' '}
            <button type="button" className="kfont-link" onClick={() => setPicking(true)}>
              {t('Depuis Fichiers…')}
            </button>
          </span>
          <button type="button" className="kfont-btn" onClick={() => onClose()}>
            {t('Annuler')}
          </button>
          <button
            type="button"
            className="kfont-btn kfont-btn--primary"
            disabled={busy || !!progress || !token || adding === 0}
            onClick={() => void commit()}
          >
            {t('Importer')}
          </button>
        </div>
      </div>
    </div>
  );
}
