import { useEffect, useState } from 'react';
import { useT } from '@kumolys-web/i18n';
import type { UpdateInfo, UpdateState } from '../../shared/ipc';
import { errorText } from './Connection';
import { logo, productText } from './brand';
import { PRODUCT_NAME, SUBLIME } from '../../shared/edition';

/**
 * Mises à jour signées (maquettes captures/maquettes-substation-bureau-installateurs, écrans
 * 1 à 4) : fenêtre « Une mise à jour est disponible », téléchargement puis « prête », refus si
 * la signature ne correspond pas, et Préférences › Mises à jour.
 */

const bridge = window.kumolysDesktop;

export function useUpdates(): [UpdateInfo | null, (info: UpdateInfo) => void] {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    let alive = true;
    void bridge.updates().then((i) => alive && setInfo(i));
    const off = bridge.onUpdateChange((state) => setInfo((i) => (i ? { ...i, state } : i)));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return [info, setInfo];
}

function useFocused(): boolean {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const on = () => setFocused(true);
    const off = () => setFocused(false);
    window.addEventListener('focus', on);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('focus', on);
      window.removeEventListener('blur', off);
    };
  }, []);
  return focused;
}

function megabytes(n: number): string {
  return String(Math.max(1, Math.round(n / 1_000_000)));
}

/** Nouveautés dans la langue de l'interface, sinon en anglais, sinon en français. */
function notesFor(notes: Record<string, string>, locale: string): string {
  return notes[locale] ?? notes[locale.split('-')[0] ?? ''] ?? notes.en ?? notes.fr ?? '';
}

/** Fenêtre de mise à jour, affichée dans la fenêtre active seulement. */
export function UpdateDialog({ version }: { version: string }) {
  const { t, locale } = useT();
  const [info] = useUpdates();
  const focused = useFocused();
  const [background, setBackground] = useState(false);
  const [details, setDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s: UpdateState | undefined = info?.state;
  useEffect(() => {
    if (s?.status !== 'downloading') setBackground(false);
  }, [s?.status]);
  if (!info || !s || !focused) return null;
  const linuxPackage = info.installKind === 'deb' || info.installKind === 'rpm';
  const run = (p: Promise<unknown>) => p.catch((err: unknown) => setError(errorText(err)));

  let body: React.ReactNode = null;
  if (s.status === 'available' && !info.prefs.background) {
    body = (
      <>
        <div className="dk-up__head">
          <img src={logo} alt="" />
          <div>
            <h2 id="dk-up-title">{t('Une mise à jour est disponible')}</h2>
            <p className="dk-muted">
              {productText(
                t('Kumolys Substation {version} · vous avez la {current}', {
                  version: s.version,
                  current: version,
                }),
              )}
            </p>
          </div>
        </div>
        <h3>{t('Nouveautés')}</h3>
        <div className="dk-up__notes">{notesFor(s.notes, locale)}</div>
        <p className="dk-ok">✓ {t('Publiée par Kumolys, signature vérifiée')}</p>
        <div className="dk-row dk-row--end">
          <button
            type="button"
            className="dk-btn"
            onClick={() => void run(bridge.dismissUpdate(true))}
          >
            {t('Ignorer cette version')}
          </button>
          <button
            type="button"
            className="dk-btn"
            onClick={() => void run(bridge.dismissUpdate(false))}
          >
            {t('Plus tard')}
          </button>
          <button
            type="button"
            className="dk-btn dk-btn--primary"
            onClick={() => void run(bridge.downloadUpdate())}
          >
            {t('Télécharger et installer')}
          </button>
        </div>
      </>
    );
  } else if (s.status === 'downloading' && !info.prefs.background && !background) {
    const pct = s.total ? Math.round((s.received / s.total) * 100) : 0;
    body = (
      <>
        <h2 id="dk-up-title">{t('Téléchargement de la {version}…', { version: s.version })}</h2>
        <div
          className="dk-up__prog"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${pct}%` }} />
        </div>
        <p className="dk-muted">
          {t('{received} Mo sur {total} Mo', {
            received: megabytes(s.received),
            total: megabytes(s.total),
          })}
        </p>
        <div className="dk-row dk-row--end">
          <button type="button" className="dk-btn" onClick={() => bridge.cancelUpdate()}>
            {t('Annuler')}
          </button>
          <button type="button" className="dk-btn" onClick={() => setBackground(true)}>
            {t('Continuer en arrière-plan')}
          </button>
        </div>
      </>
    );
  } else if (s.status === 'ready' && !s.scheduled) {
    body = (
      <>
        <h2 id="dk-up-title">{t('La mise à jour {version} est prête', { version: s.version })}</h2>
        <p className="dk-ok">✓ {t('Fichier vérifié (empreinte SHA-512 signée par Kumolys)')}</p>
        <p className="dk-muted">
          {SUBLIME
            ? t('Vos fichiers ouverts seront enregistrés avant de redémarrer.')
            : t(
                'Vos fichiers ouverts seront enregistrés avant de redémarrer. Les modifications en co-édition sont déjà sur l’instance.',
              )}
        </p>
        <div className="dk-row dk-row--end">
          <button
            type="button"
            className="dk-btn"
            onClick={() => void run(bridge.installUpdate(false))}
          >
            {t('À la fermeture de l’app')}
          </button>
          <button
            type="button"
            className="dk-btn dk-btn--primary"
            onClick={() => void run(bridge.installUpdate(true))}
          >
            {linuxPackage ? t('Installer…') : t('Redémarrer maintenant')}
          </button>
        </div>
      </>
    );
  } else if (s.status === 'rejected') {
    body = (
      <>
        <h2 id="dk-up-title">{t('Mise à jour refusée')}</h2>
        <div className="dk-up__red">
          {s.version
            ? t(
                'La mise à jour {version} ne porte pas une signature valide de Kumolys. Elle a été supprimée sans être installée.',
                { version: s.version },
              )
            : t(
                'La liste des mises à jour ne porte pas une signature valide de Kumolys. Rien n’a été installé.',
              )}
        </div>
        <p className="dk-muted">
          {t(
            'Cela peut venir d’un téléchargement abîmé ou d’un fichier modifié en chemin. Votre version actuelle ({current}) continue de fonctionner. L’app réessaiera à la prochaine vérification.',
            { current: version },
          )}
        </p>
        <button
          type="button"
          className="dk-btn dk-btn--small"
          aria-expanded={details}
          onClick={() => setDetails((d) => !d)}
        >
          {details ? '▾' : '▸'} {t('Détails')}
        </button>
        {details && (
          <div className="dk-mono">
            {s.step === 'manifest'
              ? t('Étape : signature Ed25519 de latest.json')
              : t('Étape : empreinte SHA-512 du fichier')}
            <br />
            {s.url}
          </div>
        )}
        <div className="dk-row dk-row--end">
          <button type="button" className="dk-btn" onClick={() => bridge.reportUpdateProblem()}>
            {t('Signaler le problème')}
          </button>
          <button
            type="button"
            className="dk-btn dk-btn--primary"
            onClick={() => void run(bridge.dismissUpdate(false))}
          >
            OK
          </button>
        </div>
      </>
    );
  }
  if (!body) return null;
  return (
    <div className="dk-modal" role="dialog" aria-modal="true" aria-labelledby="dk-up-title">
      <div className={`dk-dlg dk-up${s.status === 'rejected' ? ' dk-up--red' : ''}`}>
        {body}
        {error && <p className="dk-error">{error}</p>}
      </div>
    </div>
  );
}

/** Préférences › Mises à jour (écran 4). */
export function UpdatesPanel({ version, platform }: { version: string; platform: string }) {
  const { t, locale } = useT();
  const [info, setInfo] = useUpdates();
  const [error, setError] = useState<string | null>(null);
  // Ouverte par « Rechercher des mises à jour… » ou par la personne : on cherche tout de suite.
  useEffect(() => {
    void bridge.checkForUpdates().catch(() => undefined);
  }, []);
  if (!info) return null;
  const { prefs, state } = info;
  const set = (patch: Partial<typeof prefs>) =>
    bridge
      .setUpdatePrefs(patch)
      .then((p) => setInfo({ ...info, prefs: p }))
      .catch((err: unknown) => setError(errorText(err)));
  const check = () => bridge.checkForUpdates().catch((err: unknown) => setError(errorText(err)));
  const when = prefs.lastCheck
    ? new Date(prefs.lastCheck).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
    : null;
  const status =
    state.status === 'checking'
      ? t('Recherche en cours…')
      : state.status === 'current'
        ? t('à jour')
        : state.status === 'available' || state.status === 'downloading'
          ? t('version {version} disponible', { version: state.version })
          : state.status === 'ready'
            ? t('version {version} prête à installer', { version: state.version })
            : state.status === 'error'
              ? t('recherche impossible ({message})', { message: state.message })
              : state.status === 'rejected'
                ? t('mise à jour refusée (signature)')
                : null;
  const system = platform === 'darwin' ? 'macOS' : platform === 'win32' ? 'Windows' : 'Linux';
  return (
    <div className="dk-instances dk-updates">
      <h1>{t('Mises à jour')}</h1>
      <p>
        {t('Version installée :')}{' '}
        <b>
          {PRODUCT_NAME} {version}
        </b>{' '}
        <span className="dk-muted">
          ({system}, {info.installKind})
        </span>
      </p>
      <label className="dk-check">
        <input
          type="checkbox"
          checked={prefs.auto}
          onChange={(e) => void set({ auto: e.target.checked })}
        />
        {t('Rechercher les mises à jour automatiquement')}
      </label>
      <label className="dk-check">
        <input
          type="checkbox"
          checked={prefs.background}
          onChange={(e) => void set({ background: e.target.checked })}
        />
        {t('Télécharger les mises à jour en arrière-plan')}
      </label>
      <label className="dk-check">
        <input
          type="checkbox"
          checked={prefs.installOnQuit}
          onChange={(e) => void set({ installOnQuit: e.target.checked })}
        />
        {t('Installer toute seule à la fermeture de l’app, sans demander')}
      </label>
      <div className="dk-row">
        <button
          type="button"
          className="dk-btn"
          disabled={state.status === 'checking' || state.status === 'downloading'}
          onClick={() => void check()}
        >
          {t('Rechercher maintenant')}
        </button>
        <span className="dk-muted">
          {[when && t('Dernière recherche : {when}', { when }), status].filter(Boolean).join(' · ')}
        </span>
      </div>
      {error && <p className="dk-error">{error}</p>}
      <h2>{t('Versions ignorées')}</h2>
      {prefs.skipped.length ? (
        <p>
          {prefs.skipped.join(', ')}{' '}
          <button
            type="button"
            className="dk-btn dk-btn--small"
            onClick={() => void set({ skipped: [] })}
          >
            {t('Ne plus ignorer')}
          </button>
        </p>
      ) : (
        <p className="dk-muted">{t('Aucune')}</p>
      )}
      <h2>{t('Sécurité')}</h2>
      <p className="dk-muted">
        {t(
          'Chaque mise à jour est vérifiée avec la clé publique Ed25519 de Kumolys avant installation.',
        )}
        <br />
        {t('Empreinte de la clé :')} <code className="dk-code">{info.keyFingerprint}</code>
      </p>
    </div>
  );
}
