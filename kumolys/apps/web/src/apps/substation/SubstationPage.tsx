import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as Y from 'yjs';
import type { SessionUser } from '@kumolys/shared';
import { baseName } from '@kumolys/shared';
import { api, ApiError, filesApi } from '../../api';
import { useCollabDoc, type CollabSession, type CollabState } from '../../collab';
import { readAssProjectInfo, resolveMediaPath } from '@kumolys/subtitle-formats';
import { parseFile, serializeFile, type ParsedFile } from './fileFormat';
import { kumolysMediaUrl } from './waveform/media';
import { isAssFile, projectSectionForSave } from './projectSection';
import { LOCAL, ProjectReader, SEED, writeProject } from './projectDoc';
import { useToolbarSlot } from './toolbarSlot';
import { SubstationContext, type SubstationEnv } from './SubstationContext';
import { EditorPage } from './ui/routes/EditorPage';
import { setKumolysUser } from './ui/state/authStore';
import { useCpsSettingsStore } from './ui/state/cpsSettingsStore';
import { useSettingsStore } from './ui/state/settingsStore';
import { useUiStore } from './ui/state/uiStore';
import { useT, N_ } from '../../i18n';

/** Sessions en cours d'enregistrement (un seul envoi à la fois par fichier ouvert). */
const savingSessions = new WeakSet<CollabSession>();

/** Enregistrement automatique : ce délai après la dernière modification de cette personne. */
const AUTOSAVE_MS = 10_000;
/** Pendant une saisie continue, on enregistre quand même au plus tard toutes les 30 s. */
const AUTOSAVE_MAX_MS = 30_000;

interface Props {
  space: string;
  path: string;
  /** Nom du fichier (un fichier partagé seul a pour chemin « / »). */
  name: string;
  /** Retour à l'accueil (Kumolys Substation pour Android et ordinateur). */
  onClose?: () => void;
}

/** Page Substation : compte du bureau, puis fichier ouvert en co-édition. */
export function SubstationPage({ space, path, name, onClose }: Props) {
  const { t } = useT();
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    api.me().then(
      (u) => {
        if (cancelled) return;
        setUser(u);
        if (u) setKumolysUser(u);
      },
      () => {
        if (!cancelled) setUser(null);
      },
    );
    void useSettingsStore.getState().fetchSettings();
    void useCpsSettingsStore.getState().fetchEffective();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!space || !path)
    return <Message>{t('Aucun fichier ouvert. Ouvrez un sous-titre depuis Fichiers.')}</Message>;
  if (user === undefined) return <Message>{t('Chargement…')}</Message>;
  if (user === null) return <Message>{t('Session expirée : reconnectez-vous au bureau.')}</Message>;
  return (
    <SubstationFile
      key={`${space}|${path}`}
      space={space}
      path={path}
      name={name || baseName(path)}
      user={user}
      onClose={onClose}
    />
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div className="kumolys-substation__message" role="status">
      <p>{children}</p>
    </div>
  );
}

/**
 * Vidéo de la section projet d'un .ass (« Video File », relative au fichier) : cherchée à côté
 * du fichier dans Kumolys et ouverte pour tout le monde. Introuvable, l'éditeur le signale
 * (voir ProjectRestore) et garde l'éventuel lien « Video URL » du fichier.
 */
async function withProjectVideo(parsed: ParsedFile, space: string, path: string) {
  if (!useUiStore.getState().projectOpenVideo || path === '/') return parsed;
  // Sans vidéo, l'audio du projet (Audio File) est lu à sa place.
  const info = readAssProjectInfo(parsed.assProject);
  const rel = info.videoFile ?? info.audioFile;
  const abs = rel ? resolveMediaPath(path, rel) : null;
  if (!abs) return parsed;
  try {
    const entry = await filesApi.stat(space, abs);
    if (entry.isDir) return parsed;
    return {
      ...parsed,
      videoUrl: kumolysMediaUrl(entry.id, entry.name),
      videoPath: { space, path: abs },
    };
  } catch {
    return parsed;
  }
}

/** L'état d'enregistrement va dans la barre de la grille dès qu'elle est affichée. */
function SaveStatus({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  return slot ? createPortal(children, slot) : <>{children}</>;
}

function statusText(state: CollabState, canWrite: boolean, saving: boolean): string | null {
  if (state.status === 'error') return state.error ?? N_('Erreur.');
  if (state.status === 'connecting') return N_('Connexion…');
  if (state.status === 'offline')
    return canWrite ? N_('Hors ligne : vos modifications partiront au retour') : N_('Hors ligne');
  if (!canWrite) return N_('Lecture seule');
  if (saving) return N_('Enregistrement…');
  return state.dirty ? N_('Modifications non enregistrées') : N_('Enregistré');
}

function SubstationFile({ space, path, name, user, onClose }: Props & { user: SessionUser }) {
  const { t } = useT();
  const { session, state, canWrite, others } = useCollabDoc(space, path);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uiZoom = useUiStore((s) => s.uiZoom);

  const reader = useMemo(
    () => (session ? new ProjectReader(session.doc, String(session.fileId)) : null),
    [session],
  );

  const save = useCallback(
    async (s: CollabSession, r: ProjectReader, manual = false) => {
      if (savingSessions.has(s) || !s.canWrite || s.replaced) return;
      savingSessions.add(s);
      try {
        // Section projet d'un .ass (vidéo, ligne courante) : la question n'est posée que sur
        // Ctrl+S ; l'enregistrement automatique reprend la dernière réponse.
        const assProject = isAssFile(name)
          ? await projectSectionForSave(s.doc, r.project(), r.meta(), manual)
          : undefined;
        if (assProject === null) return;
        setSaving(true);
        setError(null);
        const project = r.project();
        await s.beginSave();
        await filesApi.writeContent(s.fileId, new Blob([serializeFile(name, project, assProject)]));
        await s.markSaved();
      } catch (err) {
        setError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : t('Enregistrement impossible.'),
        );
      } finally {
        savingSessions.delete(s);
        setSaving(false);
      }
    },
    [name, t],
  );

  // Document vide : ce client le remplit à partir du fichier.
  useEffect(() => {
    if (!session || !state.needsSeed) return;
    let cancelled = false;
    fetch(filesApi.contentUrl(session.fileId), { credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok)
          throw new Error(t('Lecture du fichier impossible ({status}).', { status: res.status }));
        return res.text();
      })
      .then(async (text) => {
        if (cancelled) return;
        const parsed = await withProjectVideo(parseFile(name, text), space, path);
        if (cancelled) return;
        // Le document est alors le fichier lui-même : rien à enregistrer tant que personne ne
        // le modifie (avant : « Modifications non enregistrées » dès l'ouverture).
        session.seed((doc) => writeProject(doc, parsed, user.displayName, SEED), { clean: true });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('Lecture impossible.'));
      });
    return () => {
      cancelled = true;
    };
  }, [session, state.needsSeed, name, space, path, user.displayName, t]);

  // Enregistrement automatique après ses propres modifications, et à la fermeture.
  useEffect(() => {
    if (!session || !reader || !session.canWrite) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Début de la rafale de modifications non enregistrées (pour le plafond de 30 s).
    let firstPendingAt: number | null = null;
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      // Ses propres modifications, annuler/rétablir compris (pas celles reçues des autres).
      if (origin !== LOCAL && !(origin instanceof Y.UndoManager)) return;
      if (timer) clearTimeout(timer);
      const now = Date.now();
      firstPendingAt ??= now;
      const delay = Math.max(0, Math.min(AUTOSAVE_MS, firstPendingAt + AUTOSAVE_MAX_MS - now));
      timer = setTimeout(() => {
        timer = null;
        firstPendingAt = null;
        void save(session, reader);
      }, delay);
    };
    const flush = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
        firstPendingAt = null;
        if (session.getState().dirty && session.getState().status === 'synced')
          void save(session, reader);
      }
    };
    session.doc.on('update', onUpdate);
    window.addEventListener('pagehide', flush);
    return () => {
      session.doc.off('update', onUpdate);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [session, reader, save]);

  const env = useMemo<SubstationEnv | null>(
    () =>
      session && reader
        ? {
            file: { space, path, name },
            fileId: session.fileId,
            session,
            reader,
            canWrite,
            // Dans Kumolys, qui peut modifier le fichier gère aussi ses styles et son en-tête ;
            // le partage, lui, se règle dans Fichiers.
            canShare: canWrite,
            user: {
              id: user.id,
              displayName: user.displayName,
              isAdmin: user.isAdmin,
              avatarVersion: user.avatarVersion ?? null,
            },
            save: () => save(session, reader, true),
            onClose,
          }
        : null,
    [session, reader, canWrite, space, path, name, user, save, onClose],
  );

  const toolbarSlot = useToolbarSlot();
  if (!env) return <Message>{error ?? t('Connexion…')}</Message>;
  if (state.needsSeed || state.status === 'connecting')
    return <Message>{error ?? t('Ouverture de {name}…', { name })}</Message>;

  const raw = statusText(state, canWrite, saving);
  const status = error ?? (raw && t(raw));
  const warn = Boolean(error) || state.status !== 'synced' || state.stale;
  return (
    <SubstationContext.Provider value={env}>
      <div className="kumolys-substation" style={{ zoom: uiZoom / 100 }}>
        <EditorPage />
      </div>
      {status && (
        <SaveStatus slot={toolbarSlot}>
          <div
            className={`kumolys-substation__status${warn ? ' kumolys-substation__status--warn' : ''}`}
            role="status"
            title={
              others.length > 0
                ? t('Aussi ouvert par {names}', { names: others.map((o) => o.name).join(', ') })
                : undefined
            }
          >
            {state.stale ? `${t('Le fichier a changé ailleurs.')} ` : ''}
            {status}
          </div>
        </SaveStatus>
      )}
    </SubstationContext.Provider>
  );
}
