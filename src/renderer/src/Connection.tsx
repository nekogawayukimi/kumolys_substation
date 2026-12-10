import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@kumolys-web/i18n';
import { PROJECT_TEMPLATES } from '@kumolys-web/apps/substation/templates';
import type { InstanceSummary, LicenceInfo, ProbeResult, RecentEntry } from '../../shared/ipc';
import { logo, templateText } from './brand';
import { PRODUCT_NAME, SUBLIME } from '../../shared/edition';
import { storedAuthor } from './author';
import {
  InstanceBrowser,
  PLACE_ICONS,
  PLACE_LABELS,
  type Place,
  type PlaceKind,
} from './InstanceBrowser';

const PLACES: PlaceKind[] = ['home', 'shared', 'groups', 'servers', 'favorites'];

const bridge = window.kumolysDesktop;

export function errorText(err: unknown): string {
  return err instanceof Error
    ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(err);
}

/** État de la règle des 6 mois et des instances, tenu à jour par le processus principal. */
export function useConnection(): {
  licence: LicenceInfo | null;
  instances: InstanceSummary[];
} {
  const [licence, setLicence] = useState<LicenceInfo | null>(null);
  const [instances, setInstances] = useState<InstanceSummary[]>([]);
  useEffect(() => {
    void bridge.licence().then(setLicence);
    void bridge.instances().then(setInstances);
    const a = bridge.onLicenceChange(setLicence);
    const b = bridge.onInstancesChange(setInstances);
    return () => {
      a();
      b();
    };
  }, []);
  return { licence, instances };
}

export const licenceUsable = (l: LicenceInfo | null) => l?.status === 'ok';

/** Adresse saisie, vérification de l'instance puis connexion dans le navigateur. */
function useLogin(onDone?: () => void) {
  const { t } = useT();
  const [address, setAddress] = useState('');
  const [checked, setChecked] = useState<{ origin: string; version: string } | null>(null);
  const [untrusted, setUntrusted] = useState<Extract<ProbeResult, { kind: 'untrusted' }> | null>(
    null,
  );
  const [probeTick, setProbeTick] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Vérification de l'adresse pendant la saisie.
  useEffect(() => {
    setChecked(null);
    setError(null);
    if (!/[.:]|localhost/.test(address.trim())) return;
    const timer = setTimeout(() => {
      bridge.probeInstance(address).then(
        (r) => {
          if (r.kind === 'ok') setChecked(r);
          else setUntrusted(r);
        },
        (err: unknown) => setError(errorText(err)),
      );
    }, 600);
    return () => clearTimeout(timer);
  }, [address, probeTick]);

  const attempt = useRef(0);
  const login = useCallback(async () => {
    const mine = ++attempt.current;
    setError(null);
    setWaiting(true);
    try {
      await bridge.login(checked?.origin ?? address);
      setAddress('');
      onDone?.();
    } catch (err) {
      // Une nouvelle tentative (« Rouvrir la page ») remplace la précédente.
      if (mine !== attempt.current) return;
      const msg = errorText(err);
      if (msg !== 'Connexion annulée.') setError(msg);
    } finally {
      if (mine === attempt.current) setWaiting(false);
    }
  }, [address, checked, onDone]);

  const host = (() => {
    try {
      return new URL(checked?.origin ?? `https://${address.trim()}`).host;
    } catch {
      return address.trim();
    }
  })();

  const trust = async () => {
    if (!untrusted) return;
    try {
      await bridge.trustCertificate(untrusted.origin, untrusted.fingerprint);
      setUntrusted(null);
      setProbeTick((n) => n + 1);
    } catch (err) {
      setUntrusted(null);
      setError(errorText(err));
    }
  };

  const form = (
    <>
      {untrusted && (
        <CertificateDialog
          host={untrusted.host}
          fingerprint={untrusted.fingerprint}
          onTrust={() => void trust()}
          onCancel={() => {
            setUntrusted(null);
            setError(t('Certificat non reconnu : connexion refusée.'));
          }}
        />
      )}
      <label className="dk-field">
        <span>{t('Adresse de l’instance')}</span>
        <input
          className="dk-input"
          value={address}
          placeholder="km.exemple.fr"
          autoFocus
          spellCheck={false}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && address.trim()) void login();
          }}
        />
      </label>
      {checked && (
        <p className="dk-ok">
          ✓{' '}
          {t('Kumolys {version} trouvé, compatible avec cette version de l’app', {
            version: checked.version,
          })}
        </p>
      )}
      {error && (
        <p className="dk-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="dk-btn dk-btn--primary dk-btn--big"
        disabled={!address.trim()}
        onClick={() => void login()}
      >
        {t('Se connecter dans le navigateur')}
      </button>
    </>
  );

  const waitingScreen = (
    <div className="dk-waiting">
      <h1>{t('Terminez dans votre navigateur')}</h1>
      <p className="dk-muted">
        {t(
          'La page de connexion de {host} est ouverte. Cette fenêtre se met à jour toute seule une fois l’accès autorisé.',
          { host },
        )}
      </p>
      <div className="dk-steps">
        <div>
          <i className="dk-spin">◌</i>
          {t('En attente de {host}…', { host })}
        </div>
      </div>
      <div className="dk-row">
        <button type="button" className="dk-btn" onClick={() => void login()}>
          {t('Rouvrir la page')}
        </button>
        <button type="button" className="dk-btn" onClick={() => bridge.cancelLogin()}>
          {t('Annuler')}
        </button>
      </div>
    </div>
  );
  return { form, waiting, waitingScreen };
}

/** Certificat non reconnu : l'empreinte SHA-256 ne s'affiche qu'avec « Détails » (Yukimi). */
function CertificateDialog({
  host,
  fingerprint,
  onTrust,
  onCancel,
}: {
  host: string;
  fingerprint: string;
  onTrust: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [details, setDetails] = useState(false);
  return (
    <div className="dk-modal" role="dialog" aria-modal="true" aria-labelledby="dk-cert-title">
      <div className="dk-dlg">
        <h2 id="dk-cert-title">{t('Certificat non reconnu')}</h2>
        <p className="dk-muted">
          {t(
            'Le certificat de {host} n’est pas signé par une autorité connue. Ne continuez que si vous savez que cette instance utilise son propre certificat.',
            { host },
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
        {details && <div className="dk-mono">SHA-256 : {fingerprint}</div>}
        <div className="dk-row dk-row--end">
          <button type="button" className="dk-btn" onClick={onCancel}>
            {t('Annuler')}
          </button>
          <button type="button" className="dk-btn dk-btn--primary" onClick={onTrust}>
            {t('Faire confiance à cette instance')}
          </button>
        </div>
        <p className="dk-muted dk-small">
          {t(
            'Mémorisé pour cette instance seulement. Si l’empreinte change, l’app le refusera et vous préviendra.',
          )}
        </p>
      </div>
    </div>
  );
}

/** Premier lancement, échéance des 6 mois ou horloge reculée : seule la connexion s'affiche. */
export function LoginScreen({ licence }: { licence: LicenceInfo | null }) {
  const { t } = useT();
  const { form, waiting, waitingScreen } = useLogin();
  if (waiting) return <main className="dk-login">{waitingScreen}</main>;
  const reason =
    licence?.status === 'expired'
      ? t(
          'L’app ne s’est connectée à aucune instance depuis 6 mois. Connectez-vous pour continuer : vos fichiers n’ont pas été effacés.',
        )
      : licence?.status === 'clock'
        ? t('L’heure de l’ordinateur a reculé. Connectez-vous à une instance pour continuer.')
        : t(
            'Connectez-vous une première fois à une instance Kumolys pour activer l’app. Ensuite, elle fonctionne aussi hors connexion, tant qu’elle s’est connectée à une instance dans les 6 derniers mois.',
          );
  return (
    <main className="dk-login">
      <div className="dk-login__box">
        <img src={logo} alt="" className="dk-login__logo" />
        <h1>{t('Bienvenue dans Kumolys Substation')}</h1>
        <p className="dk-muted">{reason}</p>
        <div className="dk-login__form">{form}</div>
        <div className="dk-steps">
          <div>
            <i>1</i>
            {t(
              'Votre navigateur s’ouvre sur la page de connexion de l’instance (connexion unique comprise).',
            )}
          </div>
          <div>
            <i>2</i>
            {t('Vous autorisez « Kumolys Substation » à accéder à vos fichiers et à Substation.')}
          </div>
          <div>
            <i>3</i>
            {t('Vous revenez ici : l’app ne voit jamais votre mot de passe.')}
          </div>
        </div>
      </div>
    </main>
  );
}

type View = 'home' | 'instances' | 'folders' | Place;

export function HomeScreen({
  licence,
  instances,
  onNew,
  onOpen,
  onOpenRecent,
  error,
}: {
  licence: LicenceInfo | null;
  instances: InstanceSummary[];
  onNew: (templateId: string) => void;
  onOpen: () => void;
  onOpenRecent: (id: string) => void;
  error: string | null;
}) {
  const { t } = useT();
  const [view, setView] = useState<View>('home');
  const [recents, setRecents] = useState<RecentEntry[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  useEffect(() => {
    void bridge.recents().then(setRecents);
    const refresh = () => void bridge.recents().then(setRecents);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  const userName = SUBLIME
    ? storedAuthor() || undefined
    : instances.find((i) => i.connected && i.userName)?.userName;
  const browsed = typeof view === 'object' ? instances.find((i) => i.origin === view.origin) : null;

  return (
    <div className="dk-home">
      <aside className="dk-side">
        <div className="dk-brand">
          <img src={logo} alt="" />
          {SUBLIME ? (
            <div>
              <b>{PRODUCT_NAME}</b>
            </div>
          ) : (
            <div>
              <b>Substation</b>
              <span>{t('Sous-titrage')}</span>
            </div>
          )}
        </div>
        <button type="button" className="dk-btn dk-btn--primary" onClick={() => onNew('ass')}>
          + {t('Nouveau projet')}
        </button>
        <button type="button" className="dk-btn" onClick={onOpen}>
          📂 {t('Ouvrir…')}
        </button>
        {SUBLIME ? (
          <>
            <div className="dk-sec">{t('Projets')}</div>
            <button
              type="button"
              className={`dk-it${view === 'home' ? ' dk-it--on' : ''}`}
              onClick={() => setView('home')}
            >
              <span className="dk-it__icon">🕘</span>
              <span>
                {t('Accueil')}
                <small>{t('Récents et modèles')}</small>
              </span>
            </button>
            <button
              type="button"
              className={`dk-it${view === 'folders' ? ' dk-it--on' : ''}`}
              onClick={() => setView('folders')}
            >
              <span className="dk-it__icon">📁</span>
              <span>{t('Dossiers récents')}</span>
            </button>
            <div className="dk-grow" />
            <button
              type="button"
              className="dk-it"
              onClick={() => bridge.openPreferences('general')}
            >
              ⚙ {t('Préférences')}
            </button>
          </>
        ) : (
          <>
            <div className="dk-sec">{t('Sources')}</div>
            <button
              type="button"
              className={`dk-it${view === 'home' ? ' dk-it--on' : ''}`}
              onClick={() => setView('home')}
            >
              <span className="dk-it__icon">🕘</span>
              <span>
                {t('Accueil')}
                <small>{t('Récents et modèles')}</small>
              </span>
            </button>
            <button type="button" className="dk-it" onClick={onOpen}>
              <span className="dk-it__icon">🖥</span>
              <span>
                {t('Sur cet ordinateur')}
                <small>{t('Fichiers du disque')}</small>
              </span>
            </button>
            {instances.map((i) => (
              <div key={i.origin} className="dk-group">
                <div className="dk-it dk-it--group" title={i.origin}>
                  <span
                    className={`dk-dot${i.connected && !i.unreachable ? '' : ' dk-dot--off'}`}
                  />
                  <span>
                    {i.host}
                    <small>
                      {[
                        i.userName,
                        !i.connected
                          ? t('déconnecté')
                          : i.unreachable
                            ? t('injoignable')
                            : t('connecté'),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </div>
                {i.connected &&
                  PLACES.map((kind) => (
                    <button
                      type="button"
                      key={kind}
                      className={`dk-it dk-it--sub${
                        typeof view === 'object' && view.origin === i.origin && view.kind === kind
                          ? ' dk-it--on'
                          : ''
                      }`}
                      onClick={() => setView({ origin: i.origin, kind })}
                    >
                      <span className="dk-it__icon">{PLACE_ICONS[kind]}</span>
                      <span>{t(PLACE_LABELS[kind])}</span>
                    </button>
                  ))}
              </div>
            ))}
            <button type="button" className="dk-it dk-muted" onClick={() => setView('instances')}>
              ＋ {t('Ajouter une instance')}
            </button>
            <div className="dk-grow" />
            <button
              type="button"
              className={`dk-it${view === 'instances' ? ' dk-it--on' : ''}`}
              onClick={() => setView('instances')}
            >
              ⚙ {t('Instances')}
            </button>
          </>
        )}
      </aside>
      <main className="dk-main">
        {view === 'folders' ? (
          <RecentFolders recents={recents} onOpenRecent={onOpenRecent} />
        ) : view === 'instances' ? (
          <InstancesPanel instances={instances} />
        ) : typeof view === 'object' && browsed ? (
          <>
            {(error ?? actionError) && (
              <p className="dk-error" role="alert">
                {error ?? actionError}
              </p>
            )}
            <InstanceBrowser
              place={view}
              instance={browsed}
              onPlace={setView}
              onError={setActionError}
            />
          </>
        ) : (
          <>
            <h1>{userName ? t('Bonjour, {name}', { name: userName }) : t('Bonjour')}</h1>
            {(error ?? actionError) && (
              <p className="dk-error" role="alert">
                {error ?? actionError}
              </p>
            )}
            {recents.length > 0 && (
              <>
                <h2>{t('Récents')}</h2>
                <div className="dk-cards">
                  {recents.slice(0, 8).map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      className="dk-card"
                      onClick={() => onOpenRecent(r.id)}
                    >
                      <div className="dk-card__th">
                        <em>{r.name.split('.').pop()?.toUpperCase()}</em>
                        {!SUBLIME && <u>{r.host ? `☁ ${r.host}` : `🖥 ${t('Ordinateur')}`}</u>}
                      </div>
                      <div className="dk-card__tx">
                        <b>{r.name}</b>
                        <span>{r.where}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
            <h2>{t('Nouveau projet')}</h2>
            <div className="dk-cards dk-cards--3">
              {PROJECT_TEMPLATES.map((tpl) => (
                <button
                  type="button"
                  key={tpl.id}
                  className="dk-card dk-card--tpl"
                  onClick={() => onNew(tpl.id)}
                >
                  <div className="dk-card__tx">
                    <b>
                      {tpl.id === 'ass' ? '+ ' : ''}
                      {t(tpl.name)}
                    </b>
                    <span>{templateText(t(tpl.summary))}</span>
                  </div>
                </button>
              ))}
            </div>
            <p className="dk-muted dk-formats">ASS · SSA · SRT · WebVTT · TTML</p>
          </>
        )}
      </main>
    </div>
  );
}

/** Dossiers des fichiers récents (Kumolys SubLime), les plus récents d'abord. */
function RecentFolders({
  recents,
  onOpenRecent,
}: {
  recents: RecentEntry[];
  onOpenRecent: (id: string) => void;
}) {
  const { t } = useT();
  const folders = new Map<string, RecentEntry[]>();
  for (const r of [...recents].sort((a, b) => b.at - a.at)) {
    if (r.host) continue;
    folders.set(r.where, [...(folders.get(r.where) ?? []), r]);
  }
  return (
    <>
      <h1>{t('Dossiers récents')}</h1>
      {folders.size === 0 && <p className="dk-muted">{t('Aucun dossier récent.')}</p>}
      {[...folders].map(([where, files]) => (
        <section key={where}>
          <h2 title={where}>📁 {where}</h2>
          <div className="dk-cards">
            {files.map((r) => (
              <button
                type="button"
                key={r.id}
                className="dk-card"
                onClick={() => onOpenRecent(r.id)}
              >
                <div className="dk-card__th">
                  <em>{r.name.split('.').pop()?.toUpperCase()}</em>
                </div>
                <div className="dk-card__tx">
                  <b>{r.name}</b>
                </div>
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Préférences › Instances : connexion, déconnexion, état de chaque instance. */
export function InstancesPanel({ instances }: { instances: InstanceSummary[] }) {
  const { t, locale } = useT();
  const { form, waiting, waitingScreen } = useLogin();
  const [error, setError] = useState<string | null>(null);
  const when = (ms?: number) =>
    ms
      ? new Date(ms * (ms < 1e12 ? 1000 : 1)).toLocaleString(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—';
  if (waiting) return waitingScreen;
  return (
    <div className="dk-instances">
      <h1>{t('Instances')}</h1>
      {instances.length > 0 && (
        <table className="dk-table">
          <thead>
            <tr>
              <th>{t('Instance')}</th>
              <th>{t('Compte')}</th>
              <th>{t('Dernière attestation')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {instances.map((i) => (
              <tr key={i.origin}>
                <td>
                  <span
                    className={`dk-dot${i.revoked ? ' dk-dot--warn' : i.unreachable ? ' dk-dot--off' : ''}`}
                  />{' '}
                  {i.host}
                  <small>
                    {i.revoked
                      ? t('appareil révoqué sur l’instance')
                      : i.unreachable
                        ? t('injoignable')
                        : `Kumolys ${i.version}`}
                  </small>
                </td>
                <td>{i.userName ?? '—'}</td>
                <td>{when(i.attestedAt)}</td>
                <td className="dk-right">
                  <button
                    type="button"
                    className="dk-btn"
                    onClick={() =>
                      bridge.logout(i.origin).catch((err: unknown) => setError(errorText(err)))
                    }
                  >
                    {i.revoked ? t('Retirer') : t('Se déconnecter')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && <p className="dk-error">{error}</p>}
      <p className="dk-muted">
        {t(
          'Jetons rangés dans le trousseau du système. Se déconnecter révoque aussi l’appareil sur l’instance quand elle est joignable.',
        )}
      </p>
      <h2>{t('Ajouter une instance')}</h2>
      <div className="dk-login__form">{form}</div>
    </div>
  );
}
