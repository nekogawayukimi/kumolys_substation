import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { N_, useLanguage, useT } from '@kumolys-web/i18n';
import { ScriptsSettings } from '@kumolys-web/apps/substation/ui/components/Scripts/ScriptsSettings';
import { setHostLanguage } from '@kumolys-web/apps/substation/ui/lib/language';
import { desktopScripts } from './scriptsHost';
import { capabilities } from '@kumolys-web/apps/media/caps';
import {
  AI_PROVIDER_LABELS,
  AI_PROVIDER_MODELS,
  AI_PROVIDERS,
} from '@kumolys-web/apps/substation/ui/lib/aiProviders';
import type { AppInfo, MenuCommand, WindowContext } from '../../shared/ipc';
import type { OcrModelInfo } from '../../shared/ocr';
import type { AiStatus, MediaStatus, PreferencesSection, WhisperStatus } from '../../shared/tools';
import { errorText, InstancesPanel, useConnection } from './Connection';
import { accelerationLabel, encoderLabel, ocrAccelerationLabel } from './host';
import { UpdatesPanel } from './Updates';
import { SUBLIME } from '../../shared/edition';
import { GeneralPanel } from './GeneralPanel';
import { loadPgsOptions, savePgsOptions } from '@kumolys-web/apps/substation/tracks/pgsImport';
import { useUiStore, type ProjectSaveChoice } from '@kumolys-web/apps/substation/ui/state/uiStore';

/**
 * Fenêtre des préférences (maquettes captures/maquettes-substation-bureau-ffmpeg-whisper-ia,
 * écrans 5, 6 et 8) : Instances, Vidéo et FFmpeg, Whisper, Traduction IA.
 */
const bridge = window.kumolysDesktop;

const SECTIONS: { id: PreferencesSection; label: string }[] = [
  SUBLIME ? { id: 'general', label: N_('Général') } : { id: 'instances', label: N_('Instances') },
  { id: 'fonts', label: N_('Polices') },
  { id: 'project', label: N_('Projet dans les fichiers .ass') },
  { id: 'lines', label: N_('Liste des lignes') },
  { id: 'video', label: N_('Vidéo et FFmpeg') },
  { id: 'whisper', label: N_('Whisper') },
  { id: 'ocr', label: N_('OCR des sous-titres') },
  { id: 'ai', label: N_('Traduction IA') },
  { id: 'grammar', label: N_('Correcteur') },
  { id: 'scripts', label: N_('Scripts') },
  { id: 'updates', label: N_('Mises à jour') },
].filter((s) => s.id !== 'ocr' || bridge.ocrSupported) as {
  id: PreferencesSection;
  label: string;
}[];

/** Préférences › Général (Kumolys SubLime) : nom d'auteur des modifications. */
function GeneralSection() {
  const { t } = useT();
  return (
    <div className="dk-prefs__page">
      <h1>{t('Général')}</h1>
      <GeneralPanel />
    </div>
  );
}

/** Taille lisible (Mo, Go, unités décimales comme la fenêtre Whisper) dans la langue de l'interface. */
export function formatSize(bytes: number, locale: string): string {
  const gb = bytes / 1e9;
  if (gb >= 1)
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: 'gigabyte',
      maximumFractionDigits: 1,
    }).format(gb);
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: 0,
  }).format(bytes / 1e6);
}

/** Recharge quand les préférences changent (dans cette fenêtre ou une autre). */
function useTool<T>(load: () => Promise<T>): [T | null, () => void] {
  const [value, setValue] = useState<T | null>(null);
  const refresh = useCallback(() => {
    void load()
      .then(setValue)
      .catch(() => undefined);
  }, [load]);
  useEffect(() => {
    refresh();
    return bridge.onToolsChange(refresh);
  }, [refresh]);
  return [value, refresh];
}

export function PreferencesApp({ ctx }: { ctx: WindowContext }) {
  const { t } = useT();
  const [section, setSection] = useState<PreferencesSection>(ctx.section ?? 'video');
  const { instances } = useConnection();
  useEffect(
    () =>
      bridge.onMenu((command: MenuCommand) => {
        if (command.startsWith('prefs-')) setSection(command.slice(6) as PreferencesSection);
      }),
    [],
  );
  const label = SECTIONS.find((s) => s.id === section)?.label ?? '';
  useEffect(() => {
    document.title = `${t('Préférences')} — ${t(label)}`;
  }, [t, label]);
  return (
    <div className="dk-home dk-prefs">
      <aside className="dk-side">
        {SECTIONS.map((s) => (
          <button
            type="button"
            key={s.id}
            className={`dk-it${section === s.id ? ' dk-it--on' : ''}`}
            onClick={() => setSection(s.id)}
          >
            {t(s.label)}
          </button>
        ))}
      </aside>
      <main className="dk-main">
        {section === 'general' && <GeneralSection />}
        {section === 'instances' && !SUBLIME && <InstancesPanel instances={instances} />}
        {section === 'fonts' && <FontsSection />}
        {section === 'project' && <ProjectSection />}
        {section === 'lines' && <LinesSection />}
        {section === 'video' && <VideoSection />}
        {section === 'whisper' && <WhisperSection />}
        {section === 'ocr' && <OcrSection />}
        {section === 'ai' && <AiSection />}
        {section === 'grammar' && <GrammarSection />}
        {section === 'scripts' && <ScriptsSection />}
        {section === 'updates' && <UpdatesSection />}
      </main>
    </div>
  );
}

/**
 * Préférences › Projet dans les fichiers .ass : reprise de la vidéo, de la ligne active et de
 * la position, et réponse à « Enregistrer l'emplacement de la vidéo et la ligne courante ».
 * Réglages de l'éditeur (gardés par la fenêtre, relus par les autres fenêtres).
 */
function ProjectSection() {
  const { t } = useT();
  const s = useUiStore();
  const set = (patch: Partial<typeof s>) => useUiStore.setState(patch);
  const check = (
    key: 'projectOpenVideo' | 'projectRestoreLine' | 'projectRestorePosition',
    label: string,
    detail: string,
  ) => (
    <label className="dk-check">
      <input type="checkbox" checked={s[key]} onChange={() => set({ [key]: !s[key] })} />
      {t(label)}
      <span className="dk-muted"> — {t(detail)}</span>
    </label>
  );
  const choices: [ProjectSaveChoice, string][] = [
    ['ask', N_('Demander à chaque fois')],
    ['always', N_('Toujours enregistrer')],
    ['never', N_('Ne jamais enregistrer')],
  ];
  return (
    <div className="dk-prefs__page">
      <h1>{t('Projet dans les fichiers .ass')}</h1>
      {check(
        'projectOpenVideo',
        N_('Ouvrir automatiquement la vidéo du projet'),
        N_('Video File et Audio File, chemins relatifs au .ass'),
      )}
      {check(
        'projectRestoreLine',
        N_('Revenir à la ligne active'),
        N_('Active Line et défilement de la grille (Scroll Position)'),
      )}
      {check('projectRestorePosition', N_('Revenir à la position vidéo'), N_('Video Position'))}
      <h2>{t('À l’enregistrement, écrire l’emplacement de la vidéo et la ligne courante')}</h2>
      <p className="dk-muted">{t('Choix du message « Ne plus afficher ce message »')}</p>
      {choices.map(([value, label]) => (
        <label key={value} className="dk-check">
          <input
            type="radio"
            name="project-save"
            checked={s.projectSaveSection === value}
            onChange={() => set({ projectSaveSection: value })}
          />
          {t(label)}
        </label>
      ))}
    </div>
  );
}

/**
 * Préférences › Liste des lignes : surlignage des lignes en cours de lecture et défilement qui
 * suit la lecture (maquettes captures/maquettes-surlignage-lecture, validées par Yukimi).
 */
function LinesSection() {
  const { t } = useT();
  const s = useUiStore();
  const check = (
    key: 'gridHighlightPlaying' | 'gridFollowPlayback',
    label: string,
    detail: string,
  ) => (
    <label className="dk-check">
      <input
        type="checkbox"
        checked={s[key]}
        onChange={() => useUiStore.setState({ [key]: !s[key] })}
      />
      {t(label)}
      <span className="dk-muted"> — {t(detail)}</span>
    </label>
  );
  return (
    <div className="dk-prefs__page">
      <h1>{t('Liste des lignes')}</h1>
      {check(
        'gridHighlightPlaying',
        N_('Surligner les lignes en cours de lecture'),
        N_('lignes affichées à l’image en cours, en lecture comme en pause'),
      )}
      {check(
        'gridFollowPlayback',
        N_('Faire défiler la liste pour suivre la lecture'),
        N_('la ligne lue revient dans la vue pendant la lecture'),
      )}
    </div>
  );
}

/** Préférences › Polices (maquettes « polices », écran 5). */
function FontsSection() {
  const { t, locale } = useT();
  const [status, refresh] = useTool(bridge.fontsStatus);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!status) return null;
  const p = status.prefs;
  const act = (job: Promise<unknown>) => {
    setError(null);
    setBusy(true);
    void job
      .then(refresh)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  const toggle = (key: keyof typeof p) => act(bridge.fontsSetPrefs({ [key]: !p[key] }));
  const check = (key: keyof typeof p, label: string, detail?: string) => (
    <label className="dk-check">
      <input type="checkbox" checked={p[key]} disabled={busy} onChange={() => toggle(key)} />
      {label}
      {detail && <span className="dk-muted"> — {detail}</span>}
    </label>
  );
  return (
    <div className="dk-prefs__page">
      <h1>{t('Polices')}</h1>
      <p className="dk-muted">
        {SUBLIME
          ? t(
              'L’app utilise les polices installées sur cet ordinateur et celles intégrées aux sous-titres.',
            )
          : t(
              'L’app utilise à la fois les polices des instances Kumolys et celles installées sur cet ordinateur.',
            )}
      </p>
      <h2>{t('Sources')}</h2>
      {check('attached', t('Intégrées au sous-titre ([Fonts])'))}
      {!SUBLIME && check('cloud', t('Kumolys Polices des instances connectées'))}
      {check(
        'local',
        t('Cet ordinateur'),
        status.localCount === 1
          ? t('1 police')
          : t('{n} polices', { n: status.localCount.toLocaleString(locale) }),
      )}
      {check('builtin', t('Fournies avec l’app'))}
      {!SUBLIME && (
        <>
          <h2>{t('Si une police existe à deux endroits')}</h2>
          <label className="dk-radio">
            <input
              type="radio"
              name="font-prefer"
              checked={!p.preferLocal}
              disabled={busy}
              onChange={() => act(bridge.fontsSetPrefs({ preferLocal: false }))}
            />
            {t('Préférer celle de Kumolys (même rendu que les co-éditeurs)')}
          </label>
          <label className="dk-radio">
            <input
              type="radio"
              name="font-prefer"
              checked={p.preferLocal}
              disabled={busy}
              onChange={() => act(bridge.fontsSetPrefs({ preferLocal: true }))}
            />
            {t('Préférer celle de l’ordinateur')}
          </label>
          <h2>{t('Hors ligne')}</h2>
          <div className="dk-inline">
            {check(
              'keepCloudCache',
              t('Garder les polices de Kumolys sur cet ordinateur ({size})', {
                size: formatSize(status.cacheBytes, locale),
              }),
            )}
            <button
              type="button"
              className="dk-btn"
              disabled={busy || status.cacheBytes === 0}
              onClick={() => act(bridge.fontsClearCache())}
            >
              {t('Vider')}
            </button>
          </div>
        </>
      )}
      <div className="dk-inline">
        <button
          type="button"
          className="dk-btn"
          disabled={busy}
          onClick={() => act(bridge.fontsRefresh())}
        >
          {t('Relire les polices de l’ordinateur')}
        </button>
      </div>
      {!SUBLIME && (
        <p className="dk-muted dk-small">
          {t(
            'Pour ajouter des polices pour tous les appareils et les co-éditeurs, importez-les dans Kumolys Polices sur votre instance, ou depuis la liste des polices d’un style.',
          )}
        </p>
      )}
      {error && <p className="dk-error">{error}</p>}
    </div>
  );
}

const GRAMMAR_LANGUAGE_NAMES = [N_('Français'), N_('Anglais'), N_('Espagnol'), N_('Italien')];

/**
 * Préférences › Correcteur (maquettes du correcteur, écran 5) : moteur livré avec l'app,
 * hors ligne, et choix du moteur pour les fichiers d'une instance.
 */
/** Préférences › Scripts : scripts Lua (format Automation 4) du dossier des scripts. */
function ScriptsSection() {
  const { t } = useT();
  const lang = useLanguage();
  // Fenêtre reprise de l'éditeur : dans la langue de l'app.
  setHostLanguage(lang);
  const [list, refresh] = useTool(bridge.scriptsList);
  const [timeout, setTimeoutSec] = useState<string>('');
  useEffect(() => {
    if (list) setTimeoutSec(String(list.timeoutSec));
  }, [list]);
  return (
    <div className="dk-prefs__page">
      <h1>{t('Scripts')}</h1>
      {list?.folder !== '' && <h2>{t('Emplacement')}</h2>}
      {list?.folder !== '' && (
        <div className="dk-gr-row">
          <div style={{ minWidth: 0 }}>
            <div className="dk-small" style={{ overflowWrap: 'anywhere' }}>
              {list?.folder ?? '…'}
            </div>
            <div className="dk-muted dk-small">
              {t(
                'Les fichiers .lua et .moon de ce dossier sont proposés dans Boîte à outils › Scripts.',
              )}
            </div>
          </div>
          <span style={{ display: 'flex', gap: 6, flex: 'none' }}>
            <button
              type="button"
              className="dk-btn"
              onClick={() => void bridge.scriptsChooseFolder().then(refresh)}
            >
              {t('Choisir…')}
            </button>
            <button
              type="button"
              className="dk-btn"
              onClick={() => void bridge.scriptsOpenFolder()}
            >
              {t('Ouvrir le dossier')}
            </button>
          </span>
        </div>
      )}
      <Field label={t('Durée maximale d’une exécution (secondes)')}>
        <input
          className="dk-input"
          style={{ width: 100 }}
          type="number"
          min={5}
          max={600}
          value={timeout}
          onChange={(e) => setTimeoutSec(e.target.value)}
          onBlur={() => void bridge.scriptsSetTimeout(Number(timeout)).then(refresh)}
        />
      </Field>
      <h2>{t('Scripts')}</h2>
      <ScriptsSettings host={desktopScripts} />
    </div>
  );
}

function GrammarSection() {
  const { t } = useT();
  const [status, refresh] = useTool(bridge.grammarStatus);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // L'état « en marche » change sans prévenir : relu toutes les 5 s pendant l'affichage.
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);
  if (!status) return null;
  const state = !status.available
    ? { cls: 'dk-gr-state dk-gr-state--off', text: t('Indisponible') }
    : status.running
      ? { cls: 'dk-gr-state', text: t('En marche') }
      : { cls: 'dk-gr-state', text: t('Prêt') };
  return (
    <div className="dk-prefs__page">
      <h1>{t('Correcteur')}</h1>
      <p className="dk-muted">
        {t('Le correcteur tourne sur cet ordinateur, même sans connexion. Rien n’est envoyé.')}
      </p>
      <h2>{t('Moteur intégré')}</h2>
      <div className="dk-gr-row">
        <div>
          <div>{t('État')}</div>
          <div className="dk-muted dk-small">
            {status.available
              ? t('Démarré à la première vérification, arrêté après 10 min d’inactivité.')
              : SUBLIME
                ? t('Le moteur est absent de cette copie de l’app.')
                : t(
                    'Le moteur est absent de cette copie de l’app : le correcteur de l’instance est utilisé.',
                  )}
          </div>
        </div>
        <span className={state.cls}>● {state.text}</span>
      </div>
      {status.available &&
        GRAMMAR_LANGUAGE_NAMES.map((name) => (
          <div className="dk-gr-row" key={name}>
            <div>
              <div>{t(name)}</div>
              <div className="dk-muted dk-small">{t('Installé avec l’application')}</div>
            </div>
            <span className="dk-gr-state">✓</span>
          </div>
        ))}
      {!SUBLIME && (
        <>
          <h2>{t('Fichiers d’une instance')}</h2>
          <label className="dk-check">
            <input
              type="checkbox"
              checked={status.prefs.alwaysLocal}
              disabled={!status.available}
              onChange={() => {
                setError(null);
                void bridge
                  .grammarSetPrefs({ alwaysLocal: !status.prefs.alwaysLocal })
                  .then(refresh)
                  .catch((err: unknown) => setError(errorText(err)));
              }}
            />
            {t('Toujours utiliser le moteur de cet ordinateur')}
            <span className="dk-muted">
              {' '}
              — {t('Sinon, le moteur de l’instance est utilisé quand le fichier vient d’elle.')}
            </span>
          </label>
        </>
      )}
      <h2>{t('Mon dictionnaire')}</h2>
      <p className="dk-muted">
        {SUBLIME
          ? t(
              'Gardé avec les préférences de l’éditeur. Il se modifie dans Boîte à outils › Réglages du correcteur.',
            )
          : t(
              'Gardé avec les préférences de l’éditeur ; dans la fenêtre d’une instance, synchronisé avec votre compte. Il se modifie dans Boîte à outils › Réglages du correcteur.',
            )}
      </p>
      {!SUBLIME && (
        <>
          <h2>{t('Téléphone et tablette (Android)')}</h2>
          <p className="dk-muted">
            {t('Sur Android, le correcteur passe par l’instance connectée.')}
          </p>
        </>
      )}
      {error && <p className="dk-error">{error}</p>}
    </div>
  );
}

/** Préférences › Mises à jour (maquettes « installateurs », écran 4). */
function UpdatesSection() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void bridge.info().then(setInfo);
  }, []);
  return info && <UpdatesPanel version={info.version} platform={info.platform} />;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dk-pref">
      <label className="dk-pref__label">{label}</label>
      <div className="dk-pref__value">{children}</div>
    </div>
  );
}

/** Lecture des codecs sur cet ordinateur : directe, ou par une copie préparée par FFmpeg. */
function playbackRows(
  encoder: string | null,
): { name: string; how: string; direct: boolean; warn?: boolean }[] {
  const caps = capabilities();
  const vp9Copy = encoder === 'libvpx-vp9';
  const videos: [string, string][] = [
    ['h264', 'H.264'],
    ['hevc', 'H.265 / HEVC'],
    ['vp9', 'VP9'],
    ['av1', 'AV1'],
  ];
  const rows: { name: string; how: string; direct: boolean; warn?: boolean }[] = [];
  const direct = videos.filter(([c]) => caps.video.includes(c)).map(([, n]) => n);
  if (direct.length) rows.push({ name: direct.join(', '), how: N_('directe'), direct: true });
  for (const [c, n] of videos)
    if (!caps.video.includes(c))
      rows.push({
        name: n,
        how: vp9Copy
          ? N_('copie VP9 (pas de décodage ici)')
          : N_('copie H.264 (pas de décodage ici)'),
        direct: false,
        warn: true,
      });
  const audioDirect = [
    ['aac', 'AAC'],
    ['opus', 'Opus'],
    ['pcm_s16le', 'PCM'],
  ]
    .filter(([c]) => caps.audio.includes(c!))
    .map(([, n]) => n);
  if (audioDirect.length)
    rows.push({ name: audioDirect.join(', '), how: N_('directe'), direct: true });
  const converted = [
    ['ac3', 'AC-3'],
    ['eac3', 'E-AC-3'],
    ['dts', 'DTS'],
  ]
    .filter(([c]) => !caps.audio.includes(c!))
    .map(([, n]) => n);
  if (converted.length)
    rows.push({
      name: converted.join(', '),
      how: N_('son converti en Opus, image inchangée'),
      direct: false,
    });
  rows.push({
    name: 'MP4, MKV, WebM, MOV',
    how: N_('conteneur réécrit si besoin, sans réencodage'),
    direct: false,
  });
  return rows;
}

function VideoSection() {
  const { t, locale } = useT();
  const [status] = useTool(bridge.mediaStatus);
  const [error, setError] = useState<string | null>(null);
  if (!status) return null;
  const act = (p: Promise<unknown>) => void p.catch((err: unknown) => setError(errorText(err)));
  const u = status.usage;
  const autoEncoder = status.encoder === 'auto' ? status.auto : null;
  const used = status.encoder === 'auto' ? status.auto?.name : status.encoder;
  return (
    <div className="dk-prefs__page">
      <h1>{t('Vidéo et FFmpeg')}</h1>
      <p className="dk-muted">
        {status.available && status.gpl
          ? t('FFmpeg {version} trouvé sur cet ordinateur (hors de l’app).', {
              version: status.version ?? '',
            })
          : status.available
            ? t('FFmpeg {version} (version LGPL) est inclus dans l’app.', {
                version: status.version ?? '',
              })
            : t(
                'FFmpeg est introuvable : les vidéos que le lecteur ne sait pas lire ne s’ouvriront pas.',
              )}
      </p>
      <h2>{t('Lecture sur cet ordinateur')}</h2>
      <table className="dk-table">
        <thead>
          <tr>
            <th>{t('Codec ou conteneur')}</th>
            <th>{t('Lecture')}</th>
          </tr>
        </thead>
        <tbody>
          {playbackRows(used ?? null).map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td className={r.direct ? 'dk-ok-text' : r.warn ? 'dk-warn-text' : ''}>{t(r.how)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field label={t('Encodeur des copies')}>
        <select
          className="dk-input dk-select"
          value={status.encoder}
          disabled={!status.available}
          onChange={(e) => act(bridge.setMediaPrefs({ encoder: e.target.value }))}
        >
          <option value="auto">
            {autoEncoder
              ? t('Automatique : {name}', { name: encoderLabel(autoEncoder) ?? '' })
              : t('Automatique')}
          </option>
          {status.encoders.map((e) => (
            <option key={e.name} value={e.name}>
              {encoderLabel(e)}
            </option>
          ))}
        </select>
      </Field>
      <h2>{t('Cache')}</h2>
      <Field label={t('Taille maximale')}>
        <div className="dk-inline">
          <select
            className="dk-input dk-select dk-select--small"
            value={status.cacheLimit}
            onChange={(e) => act(bridge.setMediaPrefs({ cacheLimit: Number(e.target.value) }))}
          >
            {status.cacheLimits.map((l) => (
              <option key={l} value={l}>
                {new Intl.NumberFormat(locale, { style: 'unit', unit: 'gigabyte' }).format(l / 1e9)}
              </option>
            ))}
          </select>
          <span className="dk-muted">
            {t(
              'utilisé : {total} (copies {copies} · formes d’onde {peaks} · modèles Whisper {models})',
              {
                total: formatSize(u.total, locale),
                copies: formatSize(u.copies, locale),
                peaks: formatSize(u.peaks, locale),
                models: formatSize(u.models, locale),
              },
            )}
          </span>
        </div>
        <div className="dk-inline">
          <button type="button" className="dk-btn" onClick={() => act(bridge.clearCache())}>
            {t('Vider les copies et formes d’onde')}
          </button>
          <button type="button" className="dk-btn" onClick={() => bridge.openCacheFolder()}>
            {t('Ouvrir le dossier')}
          </button>
        </div>
      </Field>
      {error && <p className="dk-error">{error}</p>}
      <p className="dk-muted dk-small">
        {t(
          'Les plus anciennes copies sont retirées d’elles-mêmes quand la limite est atteinte. Les modèles Whisper ne sont retirés que depuis Préférences › Whisper.',
        )}
      </p>
      <h2>{t('Licences')}</h2>
      <p className="dk-muted dk-small">
        {t(
          'FFmpeg (LGPL 2.1+) et whisper.cpp (MIT) sont des programmes séparés, livrés avec l’app ; leurs licences et le lien vers leurs sources sont dans le README de l’app.',
        )}
      </p>
    </div>
  );
}

function WhisperSection() {
  const { t, locale } = useT();
  const [status] = useTool(bridge.whisperStatus);
  const [downloads, setDownloads] = useState<Record<string, number>>({});
  const [aborts] = useState(() => new Map<string, AbortController>());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => aborts.forEach((a) => a.abort()), [aborts]);
  if (!status) return null;
  const act = (p: Promise<unknown>) => void p.catch((err: unknown) => setError(errorText(err)));
  const download = (id: string) => {
    const abort = new AbortController();
    aborts.set(id, abort);
    setDownloads((d) => ({ ...d, [id]: 0 }));
    setError(null);
    void bridge
      .whisperDownload(
        id,
        (p) => setDownloads((d) => ({ ...d, [id]: p })),
        (cancel) => abort.signal.addEventListener('abort', cancel, { once: true }),
      )
      .catch((err: unknown) => {
        if (!abort.signal.aborted) setError(errorText(err));
      })
      .finally(() => {
        aborts.delete(id);
        setDownloads((d) => {
          const next = { ...d };
          delete next[id];
          return next;
        });
      });
  };
  const autoLabel = status.auto ? accelerationLabel(status.auto, status.gpuName) : null;
  const availableText = status.accelerations
    .map((a) =>
      a === 'cpu'
        ? t('processeur ({cores} cœurs)', { cores: status.cores })
        : accelerationLabel(a, null),
    )
    .join(', ');
  return (
    <div className="dk-prefs__page">
      <h1>Whisper</h1>
      <p className="dk-muted">
        {status.available
          ? status.version
            ? t('Transcription sur cet ordinateur avec whisper.cpp {version}.', {
                version: status.version,
              })
            : t('Transcription sur cet ordinateur avec whisper.cpp.')
          : t('Whisper n’est pas livré avec cette version de l’app.')}
      </p>
      <h2>{t('Accélération')}</h2>
      <Field label={t('Moteur')}>
        <select
          className="dk-input dk-select"
          value={status.acceleration}
          disabled={!status.available}
          onChange={(e) => act(bridge.setWhisperAcceleration(e.target.value))}
        >
          <option value="auto">
            {autoLabel ? t('Automatique : {name}', { name: autoLabel }) : t('Automatique')}
          </option>
          {status.accelerations.map((a) => (
            <option key={a} value={a}>
              {accelerationLabel(a, status.gpuName)}
            </option>
          ))}
        </select>
      </Field>
      {status.available && (
        <p className="dk-muted dk-small">
          {t('Disponibles ici : {list}.', { list: availableText })}
        </p>
      )}
      <h2>{t('Modèles')}</h2>
      <table className="dk-table">
        <thead>
          <tr>
            <th>{t('Modèle')}</th>
            <th>{t('Taille')}</th>
            <th>{t('Mémoire conseillée')}</th>
            <th>{t('État')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {status.models.map((m) => {
            const progress = downloads[m.id];
            return (
              <tr key={m.id}>
                <td>
                  {m.custom ? (
                    <>
                      {t('Autre :')} <span className="dk-muted">{m.label}</span>
                    </>
                  ) : (
                    m.label
                  )}{' '}
                  {m.recommended && <span className="dk-pill dk-pill--blue">{t('conseillé')}</span>}
                </td>
                <td>{formatSize(m.size, locale)}</td>
                <td>{m.memory ? formatSize(m.memory, locale) : '—'}</td>
                <td>
                  {progress !== undefined ? (
                    <span className="dk-muted">
                      {t('téléchargement… {percent} %', { percent: Math.round(progress * 100) })}
                    </span>
                  ) : m.custom ? (
                    <span className="dk-pill">
                      {m.downloaded ? t('fichier du disque') : t('fichier introuvable')}
                    </span>
                  ) : m.downloaded ? (
                    <span className="dk-pill dk-pill--green">{t('téléchargé')}</span>
                  ) : (
                    <span className="dk-muted">{t('non téléchargé')}</span>
                  )}
                </td>
                <td className="dk-right">
                  {progress !== undefined ? (
                    <button
                      type="button"
                      className="dk-btn"
                      onClick={() => aborts.get(m.id)?.abort()}
                    >
                      {t('Annuler')}
                    </button>
                  ) : m.custom ? (
                    <button
                      type="button"
                      className="dk-btn"
                      onClick={() => act(bridge.whisperRemove(m.id))}
                    >
                      {t('Retirer')}
                    </button>
                  ) : m.downloaded ? (
                    <button
                      type="button"
                      className="dk-btn"
                      onClick={() => act(bridge.whisperRemove(m.id))}
                    >
                      {t('Supprimer')}
                    </button>
                  ) : (
                    <button type="button" className="dk-btn" onClick={() => download(m.id)}>
                      {t('Télécharger')}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" className="dk-btn" onClick={() => act(bridge.whisperAddModel())}>
        ＋ {t('Ajouter un modèle GGML du disque…')}
      </button>
      {error && <p className="dk-error">{error}</p>}
      <p className="dk-muted dk-small">
        {t(
          'Modèles téléchargés depuis huggingface.co/ggerganov/whisper.cpp, empreinte vérifiée avant usage. Ils comptent dans le cache de l’app ({used}).',
          { used: formatSize(status.modelsSize, locale) },
        )}
      </p>
    </div>
  );
}

/** Groupes des modèles de l'OCR, dans l'ordre des préférences. */
const OCR_GROUPS: { id: OcrModelInfo['group']; label: string; langs: string }[] = [
  { id: 'det', label: N_('Détection du texte'), langs: N_('toutes') },
  {
    id: 'latin',
    label: N_('Écritures latines, chinois et japonais'),
    langs: N_('français, anglais, espagnol, allemand, chinois, japonais…'),
  },
  { id: 'korean', label: N_('Coréen'), langs: N_('coréen') },
  {
    id: 'eslav',
    label: N_('Cyrillique (slave oriental)'),
    langs: N_('russe, ukrainien, biélorusse'),
  },
  {
    id: 'cyrillic',
    label: N_('Cyrillique (autres langues)'),
    langs: N_('bulgare, serbe, kazakh…'),
  },
  { id: 'arabic', label: N_('Arabe'), langs: N_('arabe, persan, ourdou…') },
  { id: 'devanagari', label: N_('Dévanagari'), langs: N_('hindi, marathi, népalais…') },
  {
    id: 'other',
    label: N_('Autres écritures'),
    langs: N_('thaï, grec, tamoul, télougou, kannada'),
  },
  { id: 'cls', label: N_('Redressement du texte'), langs: N_('toutes') },
  { id: 'server', label: N_('Modèles « serveur »'), langs: N_('plus précis, plus lents') },
  { id: 'spacing', label: N_('Espaces manquants'), langs: N_('dictionnaires de mots') },
];

/** Préférences › OCR des sous-titres (maquettes « OCR », écran 7). */
/** « Lancer l'OCR tout de suite » de la fenêtre PGS de l'éditeur (même réglage). */
function PgsAutoOcr() {
  const { t } = useT();
  const [auto, setAuto] = useState(() => loadPgsOptions().autoOcr);
  return (
    <label className="dk-check">
      <input
        type="checkbox"
        checked={auto}
        onChange={() => {
          savePgsOptions({ ...loadPgsOptions(), autoOcr: !auto });
          setAuto(!auto);
        }}
      />
      {t('Lancer l’OCR tout de suite à chaque ouverture d’un PGS (sans cette fenêtre)')}
    </label>
  );
}

function OcrSection() {
  const { t, locale } = useT();
  const [status] = useTool(bridge.ocrStatus);
  const [downloads, setDownloads] = useState<Record<string, number>>({});
  const [aborts] = useState(() => new Map<string, AbortController>());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => aborts.forEach((a) => a.abort()), [aborts]);
  if (!status) return null;
  const act = (p: Promise<unknown>) => void p.catch((err: unknown) => setError(errorText(err)));
  const download = (id: string) => {
    const abort = new AbortController();
    aborts.set(id, abort);
    setDownloads((d) => ({ ...d, [id]: 0 }));
    setError(null);
    void bridge
      .ocrDownload(
        id,
        (p) => setDownloads((d) => ({ ...d, [id]: p })),
        (cancel) => abort.signal.addEventListener('abort', cancel, { once: true }),
      )
      .catch((err: unknown) => {
        if (!abort.signal.aborted) setError(errorText(err));
      })
      .finally(() => {
        aborts.delete(id);
        setDownloads((d) => {
          const next = { ...d };
          delete next[id];
          return next;
        });
      });
  };
  const names = (() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language' });
    } catch {
      return null;
    }
  })();
  /** Nom technique du modèle (PP-OCRv6 small…) ou langue du dictionnaire. */
  const modelName = (id: string, group: string) => {
    if (group === 'spacing') {
      const code = id.slice('spacing-'.length);
      return names?.of(code) ?? code;
    }
    const m = /^(det|rec)-(v\d)-(\w+)$/.exec(id);
    if (m)
      return `PP-OCR${m[2]} ${m[3]} (${m[1] === 'det' ? t('détection') : t('reconnaissance')})`;
    return id === 'cls' ? 'PP-LCNet' : id;
  };
  return (
    <div className="dk-prefs__page">
      <h1>{t('OCR des sous-titres')}</h1>
      <p className="dk-muted">
        {status.available
          ? t(
              'Modèles PaddleOCR (PP-OCRv6 et PP-OCRv5) exécutés par ONNX Runtime {version} dans l’app.',
              {
                version: status.runtime,
              },
            )
          : t('FFmpeg est introuvable.')}
      </p>
      <h2>{t('Accélération')}</h2>
      <Field label={t('Moteur')}>
        <select
          className="dk-input dk-select"
          value={status.acceleration}
          onChange={(e) => act(bridge.setOcrAcceleration(e.target.value))}
        >
          <option value="auto">
            {t('Automatique : {name}', { name: ocrAccelerationLabel(status.auto, status.gpuName) })}
          </option>
          {status.accelerations.map((a) => (
            <option key={a} value={a}>
              {a === 'cpu'
                ? t('processeur ({cores} cœurs)', { cores: status.cores })
                : ocrAccelerationLabel(a, status.gpuName)}
            </option>
          ))}
        </select>
      </Field>
      <p className="dk-muted dk-small">
        {t(
          'DirectML sous Windows (toute carte graphique), Core ML sur Mac, processeur sous Linux.',
        )}
      </p>
      <h2>{t('Sous-titres en images (PGS)')}</h2>
      <PgsAutoOcr />
      <h2>{t('Modèles')}</h2>
      <table className="dk-table">
        <thead>
          <tr>
            <th>{t('Écriture')}</th>
            <th>{t('Modèle')}</th>
            <th>{t('Taille')}</th>
            <th>{t('État')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {OCR_GROUPS.flatMap((g) =>
            status.models
              .filter((m) => m.group === g.id)
              .map((m, i) => {
                const progress = downloads[m.id];
                return (
                  <tr key={m.id}>
                    <td>
                      {i === 0 && (
                        <>
                          {t(g.label)}
                          <div className="dk-muted dk-small">{t(g.langs)}</div>
                        </>
                      )}
                    </td>
                    <td>{modelName(m.id, m.group)}</td>
                    <td>{formatSize(m.size, locale)}</td>
                    <td>
                      {progress !== undefined ? (
                        <span className="dk-muted">
                          {t('téléchargement… {percent} %', {
                            percent: Math.round(progress * 100),
                          })}
                        </span>
                      ) : m.installed ? (
                        <span className="dk-pill dk-pill--green">{t('téléchargé')}</span>
                      ) : (
                        <span className="dk-muted">{t('non téléchargé')}</span>
                      )}
                    </td>
                    <td className="dk-right">
                      {progress !== undefined ? (
                        <button
                          type="button"
                          className="dk-btn"
                          onClick={() => aborts.get(m.id)?.abort()}
                        >
                          {t('Annuler')}
                        </button>
                      ) : m.installed ? (
                        <button
                          type="button"
                          className="dk-btn"
                          onClick={() => act(bridge.ocrRemove(m.id))}
                        >
                          {t('Supprimer')}
                        </button>
                      ) : (
                        <button type="button" className="dk-btn" onClick={() => download(m.id)}>
                          {t('Télécharger')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              }),
          )}
        </tbody>
      </table>
      {error && <p className="dk-error">{error}</p>}
      <p className="dk-muted dk-small">
        {t(
          'Les modèles nécessaires sont téléchargés au premier lancement de l’OCR, depuis les versions publiées du dépôt github.com/nekogawayukimi/kumolys_substation (copie des modèles PaddleOCR, licence Apache-2.0), empreinte SHA-256 vérifiée. Ils comptent dans le cache de l’app ({used}).',
          { used: formatSize(status.modelsSize, locale) },
        )}
      </p>
    </div>
  );
}

const CUSTOM = '__custom__';

function AiSection() {
  const { t } = useT();
  const [status] = useTool(bridge.aiStatus);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const [custom, setCustom] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; text: string } | 'running' | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!status) return null;
  const act = (p: Promise<unknown>) => void p.catch((err: unknown) => setError(errorText(err)));
  const provider = (status.provider ?? 'claude') as (typeof AI_PROVIDERS)[number];
  const models = AI_PROVIDER_MODELS[provider] ?? [];
  const isCustom = custom !== null || (status.model !== null && !models.includes(status.model));
  const keychainNames: Record<string, string> = {
    macos: t('Trousseau macOS'),
    windows: t('protection des données de Windows (DPAPI)'),
    gnome: t('Secret Service de GNOME'),
    kwallet: 'KWallet',
    other: t('trousseau du système'),
  };
  const saveKey = () => {
    act(
      bridge.setAiKey(key).then(() => {
        setKey('');
        setEditing(false);
        setTest(null);
      }),
    );
  };
  return (
    <div className="dk-prefs__page">
      <h1>{t('Traduction IA')}</h1>
      <p className="dk-muted">
        {SUBLIME
          ? t('L’app appelle le fournisseur directement depuis cet ordinateur.')
          : t(
              'L’app appelle le fournisseur directement depuis cet ordinateur, sans passer par une instance.',
            )}
      </p>
      <h2>{t('Fournisseur')}</h2>
      <Field label={t('Fournisseur')}>
        <select
          className="dk-input dk-select"
          value={status.provider ?? ''}
          onChange={(e) => {
            const next = e.target.value as (typeof AI_PROVIDERS)[number];
            setCustom(null);
            act(
              bridge.setAiPrefs({ provider: next, model: AI_PROVIDER_MODELS[next]?.[0] ?? null }),
            );
          }}
        >
          {!status.provider && <option value="">—</option>}
          {AI_PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {AI_PROVIDER_LABELS[p]}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('Modèle')}>
        <select
          className="dk-input dk-select"
          value={isCustom ? CUSTOM : (status.model ?? '')}
          disabled={!status.provider}
          onChange={(e) => {
            if (e.target.value === CUSTOM) return setCustom(status.model ?? '');
            setCustom(null);
            act(bridge.setAiPrefs({ model: e.target.value }));
          }}
        >
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          <option value={CUSTOM}>{t('Autre…')}</option>
        </select>
        {isCustom && (
          <input
            className="dk-input"
            value={custom ?? status.model ?? ''}
            placeholder={t('Nom exact du modèle')}
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => custom?.trim() && act(bridge.setAiPrefs({ model: custom.trim() }))}
          />
        )}
      </Field>
      <Field label={t('Clé d’API')}>
        {!status.keychain ? (
          <p className="dk-error">
            {t(
              'Aucun trousseau sécurisé sur cet ordinateur : la clé ne peut pas être enregistrée. Installez ou déverrouillez le trousseau du système (Secret Service, KWallet), puis relancez l’app.',
            )}
          </p>
        ) : editing || !status.keySet ? (
          <div className="dk-inline">
            <input
              className="dk-input dk-grow"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              placeholder={t('Collez la clé d’API')}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && key.trim() && saveKey()}
            />
            <button
              type="button"
              className="dk-btn dk-btn--primary"
              disabled={!key.trim()}
              onClick={saveKey}
            >
              {t('Enregistrer')}
            </button>
            {status.keySet && (
              <button type="button" className="dk-btn" onClick={() => setEditing(false)}>
                {t('Annuler')}
              </button>
            )}
          </div>
        ) : (
          <div className="dk-inline">
            <div className="dk-input dk-grow dk-keybox">
              <span className="dk-mono-plain">{`••••••••••••••••${status.keyEnd ?? ''}`}</span>
              <span className="dk-pill dk-pill--green">{t('dans le trousseau')}</span>
            </div>
            <button type="button" className="dk-btn" onClick={() => setEditing(true)}>
              {t('Remplacer…')}
            </button>
            <button
              type="button"
              className="dk-btn"
              onClick={() => act(bridge.clearAiKey().then(() => setTest(null)))}
            >
              {t('Supprimer')}
            </button>
          </div>
        )}
        {status.keychain && (
          <p className="dk-muted dk-small">
            {t(
              'Rangée dans le trousseau du système (ici : {name}), jamais écrite en clair sur le disque ni dans les journaux.',
              { name: keychainNames[status.keychainName] ?? keychainNames.other! },
            )}
          </p>
        )}
        <div className="dk-inline">
          <button
            type="button"
            className="dk-btn"
            disabled={!status.keySet || !status.model || test === 'running'}
            onClick={() => {
              setTest('running');
              void bridge
                .testAiKey()
                .then(() => setTest({ ok: true, text: t('Clé valide, modèle disponible') }))
                .catch((err: unknown) => setTest({ ok: false, text: errorText(err) }));
            }}
          >
            {t('Tester la clé')}
          </button>
          {test === 'running' && <span className="dk-muted">{t('Essai en cours…')}</span>}
          {test && test !== 'running' && (
            <span className={test.ok ? 'dk-ok-text' : 'dk-error'}>
              {test.ok ? '✓ ' : ''}
              {test.text}
            </span>
          )}
        </div>
      </Field>
      {error && <p className="dk-error">{error}</p>}
      {!SUBLIME && (
        <>
          <h2>{t('Fichiers d’une instance')}</h2>
          <label className="dk-radio">
            <input
              type="radio"
              name="ai-source"
              checked={status.keySource === 'instance'}
              onChange={() => act(bridge.setAiPrefs({ keySource: 'instance' }))}
            />
            {t(
              'Utiliser la clé de mon compte sur l’instance, si elle en a une (sinon celle de cet ordinateur)',
            )}
          </label>
          <label className="dk-radio">
            <input
              type="radio"
              name="ai-source"
              checked={status.keySource === 'local'}
              onChange={() => act(bridge.setAiPrefs({ keySource: 'local' }))}
            />
            {t('Toujours utiliser la clé de cet ordinateur')}
          </label>
          <p className="dk-muted dk-small dk-indent">
            {t(
              'Avec la clé du compte, la traduction passe par l’instance comme dans le navigateur. Hors connexion, c’est toujours la clé de cet ordinateur.',
            )}
          </p>
        </>
      )}
    </div>
  );
}
