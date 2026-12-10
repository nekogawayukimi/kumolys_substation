import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { App as CapApp } from '@capacitor/app';
import { useT } from '@kumolys-web/i18n';
import {
  SubstationContext,
  type SubstationEnv,
} from '@kumolys-web/apps/substation/SubstationContext';
import { EditorPage } from '@kumolys-web/apps/substation/ui/routes/EditorPage';
import { PROJECT_TEMPLATES, templateById } from '@kumolys-web/apps/substation/templates';
import type { InstanceSummary, OpenedFile, RecentEntry } from '../../shared/ipc';
import { errorText, InstancesPanel, licenceUsable, LoginScreen, useConnection } from './Connection';
import { LocalDocument, localAuthor } from './localSession';
import { setKumolysUser } from '@kumolys-web/apps/substation/ui/state/authStore';
import { logo, templateText } from './brand';
import { PRODUCT_NAME, SUBLIME } from '../../shared/edition';
import { GeneralPanel } from './GeneralPanel';

const bridge = window.kumolysDesktop;
/** Fichiers de l'appareil : enregistrement automatique, comme dans le cloud. */
const AUTOSAVE_MS = 10_000;
/** Copie de secours, comme sur ordinateur (Android peut fermer l'app à tout moment). */
const BACKUP_INTERVAL_MS = 10_000;

interface OpenFile {
  doc: LocalDocument;
  token: string | null;
}

let nextId = 1;

/**
 * Kumolys Substation pour Android (maquettes validées par Yukimi le 07/12/2026) : accueil avec
 * les sources (appareil et instances) et les récents, puis l'éditeur, disposé pour le téléphone
 * ou la tablette par l'éditeur lui-même.
 */
export function MobileApp() {
  const { t } = useT();
  const { licence, instances } = useConnection();
  const author = localAuthor(instances, null);
  const authorRef = useRef(author);
  authorRef.current = author;
  useEffect(() => {
    setKumolysUser({ id: 0, displayName: author, username: author, isAdmin: false });
  }, [author]);
  const [file, setFile] = useState<OpenFile | null>(null);
  const [screen, setScreen] = useState<'home' | 'settings' | 'new'>('home');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef(file);
  fileRef.current = file;

  const show = useCallback((opened: OpenedFile) => {
    try {
      const doc = new LocalDocument(opened.name, opened.text, authorRef.current, nextId++);
      if (opened.recovered) {
        doc.revision++;
        doc.setDirty(true);
      }
      fileRef.current?.doc.destroy();
      setFile({ doc, token: opened.token || null });
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  const open = useCallback(async () => {
    try {
      const opened = await bridge.openFile(false);
      if (opened) show(opened);
    } catch (err) {
      setError(errorText(err));
    }
  }, [show]);

  const create = useCallback(
    (templateId: string) => {
      const tpl = templateById(templateId);
      const title = t('Sans titre');
      setFile({
        doc: new LocalDocument(
          `${title}.${tpl.extension}`,
          tpl.build(title),
          authorRef.current,
          nextId++,
        ),
        token: null,
      });
      setScreen('home');
      setError(null);
    },
    [t],
  );

  /** `manual` : Ctrl+S ou Enregistrer (question sur la section projet d'un .ass). */
  const save = useCallback(async (manual = true) => {
    const current = fileRef.current;
    if (!current) return;
    try {
      const text = await current.doc.serializeForSave(manual);
      if (text === null) return;
      if (current.token) {
        await bridge.saveFile(current.token, text);
      } else {
        const saved = await bridge.saveFileAs(current.doc.name, text);
        if (!saved) return;
        current.doc.name = saved.name;
        setFile({ doc: current.doc, token: saved.token });
      }
      current.doc.setDirty(false);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  /** Retour à l'accueil : enregistre d'abord (le fichier d'un nouveau projet est demandé). */
  const close = useCallback(async () => {
    const current = fileRef.current;
    if (!current) return;
    if (current.doc.isDirty()) {
      await save(false);
      if (
        current.doc.isDirty() &&
        !window.confirm(
          t('Les modifications de « {name} » ne sont pas enregistrées. Les abandonner ?', {
            name: current.doc.name,
          }),
        )
      )
        return;
    }
    current.doc.destroy();
    setFile(null);
  }, [save, t]);

  const usable = SUBLIME || licenceUsable(licence);
  // Fichier rouvert depuis une copie de secours (app fermée avant l'enregistrement).
  useEffect(() => {
    if (!usable) return;
    void bridge.takePendingFile().then(
      (f) => f && show(f),
      (err: unknown) => setError(errorText(err)),
    );
  }, [usable, show]);

  // Enregistrement automatique des fichiers de l'appareil déjà enregistrés une fois.
  useEffect(() => {
    if (!file?.token) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = file.doc.subscribe(() => {
      clearTimeout(timer);
      if (file.doc.isDirty()) timer = setTimeout(() => void save(false), AUTOSAVE_MS);
    });
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, [file, save]);

  // Bouton Retour d'Android : éditeur → accueil, réglages → accueil, accueil → quitter.
  const back = useRef<() => void>(() => undefined);
  back.current = () => {
    if (fileRef.current) {
      // L'écran « Ligne N » du téléphone se ferme d'abord.
      const lineBack = document.querySelector<HTMLButtonElement>('.ms-phone--line .ms-phone__back');
      if (lineBack) lineBack.click();
      else void close();
    } else if (screen !== 'home') setScreen('home');
    else void CapApp.exitApp();
  };
  useEffect(() => {
    const sub = CapApp.addListener('backButton', () => back.current());
    // Mise en arrière-plan : on enregistre ce qui peut l'être.
    const pause = CapApp.addListener('pause', () => {
      if (fileRef.current?.token && fileRef.current.doc.isDirty()) void save(false);
    });
    return () => {
      void sub.then((s) => s.remove());
      void pause.then((s) => s.remove());
    };
  }, [save]);

  if (licence === null && !SUBLIME) return null;
  if (!usable && licence) return <LoginScreen licence={licence} />;
  if (file)
    return (
      <MobileEditor
        key={file.doc.fileId}
        file={file}
        save={save}
        close={close}
        error={error}
        author={author}
      />
    );
  if (screen === 'settings')
    return (
      <div className="mb-screen">
        <MobileBar
          title={SUBLIME ? t('Préférences') : t('Instances')}
          onBack={() => setScreen('home')}
        />
        <div className="mb-scroll mb-pad">
          {SUBLIME ? <GeneralPanel mobile /> : <InstancesPanel instances={instances} />}
        </div>
      </div>
    );
  if (screen === 'new')
    return (
      <div className="mb-screen">
        <MobileBar title={t('Nouveau projet')} onBack={() => setScreen('home')} />
        <div className="mb-scroll mb-pad">
          {PROJECT_TEMPLATES.map((tpl) => (
            <button type="button" key={tpl.id} className="mb-row" onClick={() => create(tpl.id)}>
              <span>
                <b>{t(tpl.name)}</b>
                <small>{templateText(t(tpl.summary))}</small>
              </span>
              <i>›</i>
            </button>
          ))}
          <p className="dk-muted dk-formats">ASS · SSA · SRT · WebVTT · TTML</p>
        </div>
      </div>
    );
  return (
    <MobileHome
      instances={instances}
      error={error}
      onNew={() => setScreen('new')}
      onOpen={() => void open()}
      onSettings={() => setScreen('settings')}
      onOpenRecent={(id) =>
        void bridge.openRecent(id, false).then(
          (f) => f && show(f),
          (err: unknown) => setError(errorText(err)),
        )
      }
      onOpenInstance={(origin) =>
        void bridge.openInstance(origin).catch((err: unknown) => setError(errorText(err)))
      }
    />
  );
}

function MobileBar({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useT();
  return (
    <header className="mb-bar">
      <button type="button" className="mb-back" onClick={onBack}>
        ‹ {t('Accueil')}
      </button>
      <h1>{title}</h1>
      <span className="mb-back" />
    </header>
  );
}

function MobileHome({
  instances,
  error,
  onNew,
  onOpen,
  onSettings,
  onOpenRecent,
  onOpenInstance,
}: {
  instances: InstanceSummary[];
  error: string | null;
  onNew: () => void;
  onOpen: () => void;
  onSettings: () => void;
  onOpenRecent: (id: string) => void;
  onOpenInstance: (origin: string) => void;
}) {
  const { t } = useT();
  const [recents, setRecents] = useState<RecentEntry[]>([]);
  useEffect(() => {
    void bridge.recents().then(setRecents);
  }, []);
  return (
    <div className="mb-screen">
      <header className="mb-bar mb-bar--home">
        <img src={logo} alt="" className="mb-logo" />
        <h1>{PRODUCT_NAME}</h1>
        <button
          type="button"
          className="mb-icon"
          aria-label={SUBLIME ? t('Préférences') : t('Instances')}
          title={SUBLIME ? t('Préférences') : t('Instances')}
          onClick={onSettings}
        >
          ⚙
        </button>
      </header>
      <div className="mb-scroll mb-pad">
        <div className="mb-actions">
          <button type="button" className="mb-btn mb-btn--primary" onClick={onNew}>
            + {t('Nouveau')}
          </button>
          <button type="button" className="mb-btn" onClick={onOpen}>
            {t('Ouvrir…')}
          </button>
        </div>
        {error && (
          <p className="dk-error" role="alert">
            {error}
          </p>
        )}
        {!SUBLIME && (
          <>
            <h2 className="mb-sec">{t('Sources')}</h2>
            <div className="mb-group">
              <button type="button" className="mb-row" onClick={onOpen}>
                <span className="mb-row__icon">📱</span>
                <span>
                  <b>{t('Sur cet appareil')}</b>
                  <small>{t('Téléchargements, Documents, carte SD')}</small>
                </span>
                <i>›</i>
              </button>
              {instances.map((i) => (
                <button
                  type="button"
                  key={i.origin}
                  className="mb-row"
                  disabled={!i.connected}
                  onClick={() => onOpenInstance(i.origin)}
                >
                  <span className="mb-row__icon">☁</span>
                  <span>
                    <b>{i.host}</b>
                    <small>
                      {[
                        !i.connected
                          ? t('déconnecté')
                          : i.unreachable
                            ? t('injoignable')
                            : t('Connecté'),
                        i.userName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <i>›</i>
                </button>
              ))}
              <button type="button" className="mb-row mb-row--muted" onClick={onSettings}>
                <span className="mb-row__icon">＋</span>
                <span>
                  <b>{t('Ajouter une instance')}</b>
                </span>
              </button>
            </div>
          </>
        )}
        {recents.length > 0 && (
          <>
            <h2 className="mb-sec">{t('Récents')}</h2>
            <div className="mb-group">
              {recents.slice(0, 12).map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className="mb-row"
                  onClick={() => onOpenRecent(r.id)}
                >
                  <span className="mb-row__icon">{r.host ? '☁' : '📄'}</span>
                  <span>
                    <b>{r.name}</b>
                    <small>{r.host || SUBLIME ? r.where : t('Sur cet appareil')}</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MobileEditor({
  file,
  save,
  close,
  error,
  author,
}: {
  file: OpenFile;
  save: () => Promise<void>;
  close: () => Promise<void>;
  error: string | null;
  author: string;
}) {
  const dirty = useSyncExternalStore(
    useCallback((cb) => file.doc.subscribe(cb), [file]),
    () => file.doc.isDirty(),
  );
  const env = useMemo<SubstationEnv>(
    () => ({
      file: { space: 'local', path: `/${file.doc.name}`, name: file.doc.name },
      fileId: file.doc.fileId,
      session: file.doc.session,
      reader: file.doc.reader,
      canWrite: true,
      canShare: true,
      user: { id: 0, displayName: author, isAdmin: true, avatarVersion: null },
      save,
      onClose: () => void close(),
    }),
    [file, save, close, author],
  );
  useEffect(() => {
    bridge.setDocumentState(file.doc.name, dirty, file.token ?? 'new');
  }, [file, dirty]);
  // Copie de secours toutes les 10 s pendant des modifications, effacée une fois enregistré.
  useEffect(() => {
    const { doc } = file;
    if (!dirty) {
      bridge.backup(doc.name, null);
      return;
    }
    let saved = -1;
    const write = () => {
      if (doc.revision === saved || !doc.isDirty()) return;
      saved = doc.revision;
      bridge.backup(doc.name, doc.serialize());
    };
    const timer = window.setInterval(write, BACKUP_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [file, dirty]);
  return (
    <SubstationContext.Provider value={env}>
      <div className="kumolys-substation mb-editor">
        <EditorPage />
      </div>
      {error && (
        <div className="desktop-status desktop-status--warn" role="alert">
          {error}
        </div>
      )}
    </SubstationContext.Provider>
  );
}
