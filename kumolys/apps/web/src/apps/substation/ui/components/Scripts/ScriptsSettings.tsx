// Réglages › Scripts : scripts installés (liés au compte dans le cloud, fichiers de l'ordinateur
// sur le bureau), catalogue de l'instance et journal des exécutions de la session.

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { SubstationCatalogScript, SubstationScriptInfo } from '@kumolys/shared';
import type { HostScripts } from '../../../lua/hostScripts';
import { scriptLibrary } from '../../../lua/library';
import { useT } from '../../lib/i18n';
import { useScriptsStore } from '../../state/scriptsStore';
import { SUBLIME } from '../../../edition';
import {
  compatColor,
  compatLabel,
  compatNoteLabel,
  extOf,
  pickScriptFile,
  readScriptFile,
  scriptTitle,
} from './scriptFiles';

type Tab = 'installed' | 'catalog' | 'journal';

const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 10px',
  borderTop: '1px solid rgba(127,127,127,0.25)',
};
const muted: CSSProperties = { opacity: 0.7, fontSize: '0.9em' };
const list: CSSProperties = {
  border: '1px solid rgba(127,127,127,0.3)',
  borderRadius: 8,
  overflow: 'hidden',
  marginTop: 8,
};

function Badge({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      style={{
        fontSize: 11,
        padding: '1px 6px',
        borderRadius: 4,
        color,
        background: `${color}22`,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

function ExtIcon({ fileName }: { fileName: string }) {
  return (
    <span
      style={{
        fontSize: 11,
        fontWeight: 600,
        minWidth: 40,
        textAlign: 'center',
        padding: '6px 2px',
        borderRadius: 6,
        background: 'rgba(127,127,127,0.18)',
      }}
    >
      {extOf(fileName)}
    </span>
  );
}

/** `host` : scripts de l'ordinateur (bureau, SubLime) ; absent : scripts liés au compte. */
export function ScriptsSettings({ host }: { host?: HostScripts } = {}) {
  const t = useT();
  const lib = useMemo(() => scriptLibrary(host), [host]);
  const { scripts, policy, journal, refresh, loaded, error } = useScriptsStore();
  const [tab, setTab] = useState<Tab>('installed');
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<SubstationCatalogScript[] | null>(null);

  useEffect(() => {
    useScriptsStore.getState().setLibrary(lib);
    void refresh();
  }, [lib, refresh]);

  useEffect(() => {
    if (tab !== 'catalog' || !(lib.kind === 'account' || SUBLIME)) return;
    let live = true;
    lib
      .catalog()
      .then((c) => live && setCatalog(c))
      .catch(
        (err: unknown) => live && setMessage(String(err instanceof Error ? err.message : err)),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setMessage(null);
    try {
      await fn();
      await useScriptsStore.getState().refresh();
    } catch (err) {
      setMessage(
        t('scripts.settings.error', { message: err instanceof Error ? err.message : String(err) }),
      );
    } finally {
      setBusy(null);
    }
  };

  const canAdd = lib.kind === 'device' || policy === 'everyone';
  const add = () =>
    void (async () => {
      const file = await pickScriptFile();
      if (!file) return;
      await act(t('scripts.settings.adding'), async () => {
        const { fileName, source, meta } = await readScriptFile(file);
        await lib.add(fileName, source, meta);
      });
    })();

  const tabs: [Tab, string][] = [
    ['installed', `${t('scripts.settings.tabInstalled')} · ${scripts.length}`],
    ...(lib.kind === 'account' || SUBLIME
      ? ([['catalog', t('scripts.settings.tabCatalog')]] as [Tab, string][])
      : []),
    ['journal', t('scripts.settings.tabJournal')],
  ];

  const installedByCatalog = new Map(
    scripts.filter((s) => s.catalogId !== null).map((s) => [s.catalogId!, s]),
  );

  const renderScript = (s: SubstationScriptInfo) => {
    const expanded = open === s.id;
    return (
      <div key={s.id}>
        <div style={row}>
          <ExtIcon fileName={s.fileName} />
          <button
            type="button"
            onClick={() => setOpen(expanded ? null : s.id)}
            style={{ all: 'unset', cursor: 'pointer', flex: 1, minWidth: 0 }}
            aria-expanded={expanded}
          >
            <div>
              <strong>{scriptTitle(s.meta, s.fileName)}</strong> {s.meta.version}
            </div>
            <div style={muted}>
              {s.catalogId !== null
                ? lib.kind === 'device'
                  ? t('scripts.settings.fromApp')
                  : t('scripts.settings.fromCatalog')
                : t('scripts.settings.fromFile')}
              {' · '}
              {t('scripts.settings.commands', { count: s.meta.macros.length })}
            </div>
          </button>
          {s.updateAvailable && s.catalogId !== null && (
            <button
              type="button"
              className="kh-btn"
              disabled={busy !== null}
              onClick={() =>
                void act(t('scripts.settings.update'), () => lib.installFromCatalog(s.catalogId!))
              }
            >
              {t('scripts.settings.update')}
            </button>
          )}
          <Badge color={compatColor(s.meta.compat)}>{compatLabel(s.meta.compat)}</Badge>
          <button
            type="button"
            role="switch"
            aria-label={t('scripts.settings.enabled')}
            aria-checked={s.enabled}
            className={`kh-toggle${s.enabled ? ' on' : ''}`}
            disabled={busy !== null}
            onClick={() => void act('toggle', () => lib.setEnabled(s.id, !s.enabled))}
          />
        </div>
        {expanded && (
          <div style={{ padding: '4px 12px 12px 60px', fontSize: '0.92em' }}>
            {s.meta.description && <p style={{ margin: '4px 0' }}>{s.meta.description}</p>}
            {s.meta.author && (
              <p style={{ ...muted, margin: '4px 0' }}>
                {t('scripts.settings.by', { author: s.meta.author })}
              </p>
            )}
            {s.meta.compatNotes.map((n) => (
              <p key={n} style={{ margin: '4px 0', color: compatColor(s.meta.compat) }}>
                {compatNoteLabel(n)}
              </p>
            ))}
            {s.meta.macros.length > 0 && (
              <>
                <div style={{ ...muted, marginTop: 8 }}>{t('scripts.settings.commandsTitle')}</div>
                <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                  {s.meta.macros.map((m) => (
                    <li key={m.index}>
                      {m.name}
                      {m.description && <span style={muted}> — {m.description}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <button
              type="button"
              className="kh-btn"
              disabled={busy !== null}
              onClick={() => {
                if (
                  window.confirm(
                    t('scripts.settings.confirmUninstall', {
                      name: scriptTitle(s.meta, s.fileName),
                    }),
                  )
                )
                  void act('remove', () => lib.remove(s.id));
              }}
            >
              {t('scripts.settings.uninstall')}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <p className="kh-lead" style={{ marginTop: 0 }}>
        {lib.kind === 'account'
          ? t('scripts.settings.introAccount')
          : t('scripts.settings.introDevice')}
      </p>
      {lib.kind === 'account' && policy !== 'everyone' && (
        <p style={{ ...muted, margin: '6px 0' }}>
          {policy === 'nobody'
            ? t('scripts.settings.policyNobody')
            : t('scripts.settings.policyCatalog')}
        </p>
      )}
      <div role="tablist" style={{ display: 'flex', gap: 6, margin: '10px 0' }}>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`kh-btn${tab === id ? ' primary' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {(message ?? error) && <p style={{ color: '#e5484d' }}>{message ?? error}</p>}
      {busy && busy !== 'toggle' && busy !== 'remove' && <p style={muted}>{busy}</p>}

      {tab === 'installed' && (
        <>
          {canAdd && policy !== 'nobody' && (
            <button type="button" className="kh-btn primary" disabled={busy !== null} onClick={add}>
              + {t('scripts.settings.add')}
            </button>
          )}
          {loaded && scripts.length === 0 ? (
            <p style={muted}>{t('scripts.settings.empty')}</p>
          ) : (
            scripts.length > 0 && <div style={list}>{scripts.map(renderScript)}</div>
          )}
        </>
      )}

      {tab === 'catalog' &&
        (catalog === null ? (
          <p style={muted}>…</p>
        ) : catalog.length === 0 ? (
          <p style={muted}>{t('scripts.settings.catalogEmpty')}</p>
        ) : (
          <div style={list}>
            {catalog.map((c) => {
              const mine = installedByCatalog.get(c.id);
              return (
                <div key={c.id} style={row}>
                  <ExtIcon fileName={c.fileName} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>
                      <strong>{scriptTitle(c.meta, c.fileName)}</strong> {c.meta.version}
                    </div>
                    <div style={muted}>
                      {c.meta.description ||
                        t('scripts.settings.commands', { count: c.meta.macros.length })}
                    </div>
                  </div>
                  <Badge color={compatColor(c.meta.compat)}>{compatLabel(c.meta.compat)}</Badge>
                  {mine && !mine.updateAvailable ? (
                    <span style={muted}>{t('scripts.settings.installed')}</span>
                  ) : (
                    <button
                      type="button"
                      className="kh-btn"
                      disabled={busy !== null || policy === 'nobody'}
                      onClick={() => void act('install', () => lib.installFromCatalog(c.id))}
                    >
                      {mine ? t('scripts.settings.update') : t('scripts.settings.install')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}

      {tab === 'journal' &&
        (journal.length === 0 ? (
          <p style={muted}>{t('scripts.settings.journalEmpty')}</p>
        ) : (
          <div style={list}>
            {journal.map((j, i) => (
              <details key={`${j.at}:${i}`} style={{ ...row, display: 'block' }}>
                <summary>
                  {new Date(j.at).toLocaleTimeString()} · {j.command}{' '}
                  <span style={muted}>
                    ({t(`scripts.journal.${j.outcome}`)}
                    {j.detail ? ` : ${j.detail}` : ''})
                  </span>
                </summary>
                {j.log.length > 0 && (
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: 11, margin: '6px 0 0' }}>
                    {j.log.join('')}
                  </pre>
                )}
              </details>
            ))}
          </div>
        ))}
    </div>
  );
}
