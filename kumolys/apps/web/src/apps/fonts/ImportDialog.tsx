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
  // Une seule case pour tout l'envoi (Idriss, 1.0.10) : vaut aussi pour les polices lues ensuite.
  const [shareAll, setShareAll] = useState(false);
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
  const shareable = library.settings.allowUnfreeShare
    ? unfree.filter((i) => i.font!.licence !== 'restreinte')
    : [];
  const restricted = unfree.filter((i) => i.font!.licence === 'restreinte');
  const adding = fonts.filter((i) => (actions[i.index] ?? 'add') !== 'skip').length;

  const commit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fontsApi.commit({
        token,
        target,
        confirmShare: shareAll ? shareable.map((i) => i.index) : [],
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
          {/* Liste déroulante (Kumolys 1.0.10) : avec beaucoup de groupes, les boutons radio
              poussaient la liste des polices hors de la fenêtre. */}
          <label className="kfont-import-target">
            <span>{t('Ajouter à')}</span>
            <select
              value={target.kind === 'group' ? `group:${target.groupId}` : target.kind}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'user' || v === 'instance') setTarget({ kind: v });
                else setTarget({ kind: 'group', groupId: Number(v.slice(6)) });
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
              {shareable.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={shareAll}
                    onChange={(e) => setShareAll(e.target.checked)}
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
              {restricted.length > 0 && (
                <p className="kfont-bad">
                  {restricted.length > 1
                    ? t(
                        '{n} polices interdisent le partage dans leurs droits d’intégration : elles ne peuvent pas être partagées.',
                        { n: String(restricted.length) },
                      )
                    : t(
                        '« {name} » interdit le partage dans ses droits d’intégration : elle ne peut pas être partagée.',
                        { name: restricted[0]!.font!.fullName },
                      )}
                </p>
              )}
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
