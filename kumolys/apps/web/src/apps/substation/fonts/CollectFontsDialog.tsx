import { useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseFontFile, weightKeyword, type CodepointRanges } from '@kumolys/shared';
import type { AssAttachment, SubtitleProject } from '@kumolys/subtitle-core';
import { encodeAssAttachment } from '@kumolys/subtitle-formats';
import { fontsApi, writeBlobFile } from '../../../api';
import { reloadFonts, useFontLibrary } from '../../../fonts/library';
import { useT } from '../../../i18n';
import { FilePickerDialog } from '../../files/FilePickerDialog';
import { SubstationContext } from '../SubstationContext';
import { substationHost } from '../hostServices';
import {
  faceBytes,
  faceFileName,
  findFace,
  missingChars,
  substituteFor,
  type CatalogFace,
} from './catalog';
import { readLocalFont, useFontCatalog } from './localFonts';
import { ORIGIN_LABELS } from './shared';
import { usedFonts, type FontUse } from './used';
import { makeZip } from './zip';
import './substation-fonts.css';

type Action =
  | 'check'
  | 'copy-here'
  | 'copy-other'
  | 'zip-here'
  | 'embed'
  | 'share'
  | 'local-folder'
  | 'local-zip';

interface Row {
  use: FontUse;
  face?: CatalogFace;
  /** Caractères que la police ne sait pas dessiner ; null : pas encore vérifié. */
  missing: number[] | null;
}

interface LogLine {
  text: string;
  level: 'info' | 'warn' | 'error';
}

const coverageCache = new Map<string, Promise<CodepointRanges>>();

async function coverageOf(face: CatalogFace): Promise<CodepointRanges> {
  if (face.attachment) return face.attachment.parsed.coverage;
  const key = face.font ? `f:${face.font.id}:${face.font.url}` : `l:${face.local?.key}`;
  let p = coverageCache.get(key);
  if (!p) {
    p = (async () => {
      if (face.font && /^\d+$/.test(face.font.id)) return fontsApi.coverage(face.font.id);
      const bytes = await faceBytes(face, readLocalFont);
      const parsed = parseFontFile(bytes);
      const same =
        parsed.find((f) => f.weight === face.weight && f.italic === face.italic) ?? parsed[0];
      return same?.coverage ?? [];
    })();
    coverageCache.set(key, p);
  }
  return p;
}

function styleWord(use: FontUse): string {
  if (use.bold && use.italic) return 'Bold Italic';
  if (use.bold) return 'Bold';
  if (use.italic) return 'Italic';
  return 'Regular';
}

function charList(cps: number[]): string {
  return cps
    .slice(0, 12)
    .map((cp) => String.fromCodePoint(cp))
    .join(' ');
}

function parentDir(path: string): string {
  const i = path.lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

function joinPath(dir: string, name: string): string {
  return `${dir.replace(/\/+$/, '')}/${name}`;
}

/**
 * Fichier › Collecter les polices… (comme le collecteur d'Aegisub) : relève les polices du
 * script, dit où chacune a été trouvée, signale les caractères qu'elle ne sait pas dessiner,
 * puis les rassemble au choix. Les licences sont respectées : une police au partage interdit
 * n'est ni copiée ni intégrée ; une police commerciale l'est avec un avertissement.
 */
export function CollectFontsDialog({
  project,
  canWrite,
  onEmbed,
  onClose,
}: {
  project: SubtitleProject;
  canWrite: boolean;
  onEmbed: (fonts: AssAttachment[]) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const env = useContext(SubstationContext);
  const host = substationHost().fonts;
  const { catalog, ready } = useFontCatalog(project.fonts);
  const { data: library } = useFontLibrary();
  const file = env?.file;
  const inCloud = Boolean(file && file.space !== 'local');
  const isAss = /\.ass$/i.test(file?.name ?? '.ass');
  const groups = library?.groups ?? [];

  const uses = useMemo(() => usedFonts(project), [project]);
  const [action, setAction] = useState<Action>(
    inCloud ? 'copy-here' : host ? 'local-folder' : 'check',
  );
  const [groupId, setGroupId] = useState<number | null>(groups[0]?.id ?? null);
  const [confirmed, setConfirmed] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);

  // Où chaque police est trouvée, puis contrôle des caractères (en arrière-plan).
  const found = useMemo(
    () =>
      ready
        ? uses.map((use) => {
            const face = findFace(catalog, use.family, use.bold, use.italic);
            return { use, ...(face ? { face } : {}) };
          })
        : [],
    [uses, catalog, ready],
  );
  const [checked, setChecked] = useState<Map<FontUse, number[]>>(new Map());
  useEffect(() => {
    let alive = true;
    for (const row of found) {
      if (!row.face) continue;
      void coverageOf(row.face)
        .then((ranges) => missingChars(ranges, row.use.chars))
        .catch(() => [])
        .then((missing) => {
          if (alive) setChecked((cur) => new Map(cur).set(row.use, missing));
        });
    }
    return () => {
      alive = false;
    };
  }, [found]);
  const rows: Row[] = found.map((r) => ({ ...r, missing: checked.get(r.use) ?? null }));

  const originLabel = (face: CatalogFace) =>
    face.origin === 'group' ? (face.groupName ?? '') : t(ORIGIN_LABELS[face.origin]);

  const report = (): LogLine[] => {
    const found = rows.filter((r) => r.face).length;
    const lines: LogLine[] = [
      {
        level: 'info',
        text: t('Polices utilisées : {n}. Trouvées : {found}.', { n: rows.length, found }),
      },
    ];
    for (const r of rows) {
      const name = `${r.use.family}${r.use.bold || r.use.italic ? ` ${styleWord(r.use)}` : ''}`;
      if (!r.face)
        lines.push({
          level: 'error',
          text: t('« {name} » introuvable : remplacée par {other}.', {
            name,
            other: substituteFor(r.use.family),
          }),
        });
      else if (r.missing?.length)
        lines.push({
          level: 'warn',
          text: t('« {name} » : caractères absents : {chars}', {
            name,
            chars: charList(r.missing),
          }),
        });
    }
    return lines;
  };

  /** Polices à rassembler (une fois chacune), avec leurs octets et ce que dit leur licence. */
  const gather = async (
    out: LogLine[],
    allowWoff: boolean,
  ): Promise<{ name: string; data: Uint8Array; face: CatalogFace }[]> => {
    const seen = new Set<CatalogFace>();
    const files: { name: string; data: Uint8Array; face: CatalogFace }[] = [];
    const names = new Set<string>();
    for (const r of rows) {
      if (!r.face || seen.has(r.face)) continue;
      seen.add(r.face);
      let data: Uint8Array;
      try {
        data = await faceBytes(r.face, readLocalFont);
      } catch (err) {
        out.push({
          level: 'error',
          text: t('« {name} » : lecture impossible ({error}).', {
            name: r.face.family,
            error: err instanceof Error ? err.message : String(err),
          }),
        });
        continue;
      }
      let licence = r.face.licence;
      if (r.face.local) {
        try {
          licence = parseFontFile(data)[0]?.licence ?? licence;
        } catch {
          // licence inconnue
        }
      }
      if (licence === 'restreinte') {
        out.push({
          level: 'error',
          text: t('« {name} » : partage interdit par sa licence, non copiée.', {
            name: r.face.family,
          }),
        });
        continue;
      }
      let name = faceFileName(r.face, data);
      if (!allowWoff && /\.woff2?$/i.test(name)) {
        out.push({
          level: 'warn',
          text: t('« {name} » : format WOFF, non intégrable au sous-titre.', {
            name: r.face.family,
          }),
        });
        continue;
      }
      if (licence !== 'libre')
        out.push({
          level: 'warn',
          text: t('« {name} » : licence non libre, copie pour votre usage seulement.', {
            name: r.face.family,
          }),
        });
      for (let n = 2; names.has(name.toLowerCase()); n++)
        name = name.replace(/(?:-\d+)?(\.[^.]+)$/, `-${n}$1`);
      names.add(name.toLowerCase());
      files.push({ name, data, face: r.face });
    }
    return files;
  };

  const run = async (target?: { space: string; dir: string }) => {
    const out = report();
    setBusy(true);
    try {
      if (action === 'check') return;
      if (action === 'share') {
        if (groupId === null) return;
        const mine = [...new Set(rows.map((r) => r.face).filter((f) => f?.origin === 'user'))];
        let moved = 0;
        for (const face of mine) {
          if (!face?.font) continue;
          if (face.licence === 'restreinte') {
            out.push({
              level: 'error',
              text: t('« {name} » : partage interdit par sa licence, non copiée.', {
                name: face.family,
              }),
            });
            continue;
          }
          try {
            await fontsApi.move(face.font.id, { kind: 'group', groupId }, confirmed);
            moved++;
          } catch (err) {
            out.push({
              level: 'error',
              text: `${face.family} : ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }
        await reloadFonts();
        out.push({ level: 'info', text: t('Polices partagées : {n}.', { n: moved }) });
        return;
      }
      const files = await gather(out, action !== 'embed');
      if (!files.length) {
        out.push({ level: 'warn', text: t('Aucune police à rassembler.') });
        return;
      }
      if (action === 'embed') {
        onEmbed(files.map((f) => ({ name: f.name, data: encodeAssAttachment(f.data) })));
        out.push({
          level: 'info',
          text: t('Polices intégrées au sous-titre : {n}.', { n: files.length }),
        });
        return;
      }
      if (action === 'local-folder' || action === 'local-zip') {
        const zipName =
          action === 'local-zip'
            ? `${(file?.name ?? 'sous-titre').replace(/\.[^.]+$/, '')}-polices.zip`
            : null;
        const where = await host?.saveFiles(
          files.map(({ name, data }) => ({ name, data })),
          zipName,
        );
        if (where) out.push({ level: 'info', text: t('Copiées dans {where}.', { where }) });
        return;
      }
      const space = target?.space ?? file?.space ?? '';
      const dir = target?.dir ?? parentDir(file?.path ?? '/');
      if (action === 'zip-here') {
        const zipName = `${(file?.name ?? 'sous-titre').replace(/\.[^.]+$/, '')}-polices.zip`;
        const zip = makeZip(files.map(({ name, data }) => ({ name, data })));
        await writeBlobFile(
          space,
          joinPath(dir, zipName),
          new Blob([zip.slice().buffer]),
          'replace',
        );
        out.push({ level: 'info', text: t('Archive créée : {name}.', { name: zipName }) });
        return;
      }
      for (const f of files)
        await writeBlobFile(
          space,
          joinPath(dir, f.name),
          new Blob([f.data.slice().buffer]),
          'replace',
        );
      out.push({
        level: 'info',
        text: t('Polices copiées : {n}, dans {where}.', { n: files.length, where: dir }),
      });
    } catch (err) {
      out.push({ level: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLog(out);
      setBusy(false);
    }
  };

  const options: { id: Action; label: string; hint?: string; show: boolean }[] = [
    { id: 'check', label: t('Vérifier seulement'), show: true },
    {
      id: 'copy-here',
      label: t('Copier dans le dossier du sous-titre'),
      hint: file ? parentDir(file.path) : '',
      show: inCloud && canWrite,
    },
    { id: 'copy-other', label: t('Copier dans un dossier de Kumolys…'), show: inCloud },
    {
      id: 'zip-here',
      label: t('Créer une archive .zip à côté du sous-titre'),
      show: inCloud && canWrite,
    },
    {
      id: 'local-folder',
      label: t('Copier dans un dossier de l’ordinateur…'),
      show: Boolean(host),
    },
    { id: 'local-zip', label: t('Créer une archive .zip sur l’ordinateur…'), show: Boolean(host) },
    {
      id: 'embed',
      label: t('Intégrer dans le sous-titre (section [Fonts])'),
      show: canWrite && isAss,
    },
    {
      id: 'share',
      label: t('Partager avec un groupe…'),
      show: inCloud && groups.length > 0 && rows.some((r) => r.face?.origin === 'user'),
    },
  ];

  const go = () => {
    if (action === 'copy-other') setPicking(true);
    else void run();
  };

  return createPortal(
    <div
      className="ssf-dialog-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="ssf-dialog" role="dialog" aria-modal="true">
        <h2>{t('Collecter les polices — {name}', { name: file?.name ?? project.name })}</h2>
        <div className="ssf-table-wrap">
          <table className="ssf-table">
            <thead>
              <tr>
                <th>{t('Police')}</th>
                <th>{t('Style')}</th>
                <th>{t('Utilisée par')}</th>
                <th>{t('Trouvée dans')}</th>
                <th>{t('Contrôle')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.use.family}|${r.use.bold}|${r.use.italic}`}>
                  <td>{r.use.family}</td>
                  <td>
                    {styleWord(r.use)}
                    {r.face && r.face.weight !== 400 && r.face.weight !== 700 && (
                      <span className="ssf-muted"> · {weightKeyword(r.face.weight)}</span>
                    )}
                  </td>
                  <td>
                    {[...r.use.styles, ...(r.use.viaTags ? ['\\fn \\b \\i'] : [])].join(', ')} ·{' '}
                    {r.use.lines.length === 1
                      ? t('1 ligne')
                      : t('{n} lignes', { n: r.use.lines.length })}
                  </td>
                  <td>
                    {r.face ? (
                      <span className={`ssf-badge ssf-badge--${r.face.origin}`}>
                        {originLabel(r.face)}
                      </span>
                    ) : (
                      <span className="ssf-badge ssf-badge--missing">{t('Introuvable')}</span>
                    )}
                  </td>
                  <td>
                    {!r.face ? (
                      <span className="ssf-error">
                        {t('Remplacée par {other}', { other: substituteFor(r.use.family) })}
                      </span>
                    ) : r.missing === null ? (
                      <span className="ssf-muted">…</span>
                    ) : r.missing.length ? (
                      <span className="ssf-warn">
                        {r.missing.length === 1
                          ? t('1 caractère absent : {chars}', { chars: charList(r.missing) })
                          : t('{n} caractères absents : {chars}', {
                              n: r.missing.length,
                              chars: charList(r.missing),
                            })}
                      </span>
                    ) : (
                      <span className="ssf-ok">✓</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="ssf-muted">
                    {ready ? t('Aucune police utilisée.') : t('Chargement…')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="ssf-collect-bottom">
          <fieldset className="ssf-actions">
            <legend>{t('Action')}</legend>
            {options
              .filter((o) => o.show)
              .map((o) => (
                <label key={o.id}>
                  <input
                    type="radio"
                    name="ssf-action"
                    checked={action === o.id}
                    onChange={() => setAction(o.id)}
                  />
                  {o.label}
                  {o.hint && <span className="ssf-muted"> ({o.hint})</span>}
                </label>
              ))}
            {action === 'share' && (
              <div className="ssf-share">
                <select
                  value={groupId ?? ''}
                  onChange={(e) => setGroupId(Number(e.target.value))}
                  aria-label={t('Groupe')}
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {t('J’ai le droit de partager les polices non libres')}
                </label>
              </div>
            )}
          </fieldset>
          <div className="ssf-log" aria-live="polite">
            {(log.length ? log : report()).map((l, i) => (
              <div key={i} className={`ssf-log--${l.level}`}>
                {l.text}
              </div>
            ))}
          </div>
        </div>
        <div className="ssf-dialog__foot">
          <button type="button" onClick={onClose}>
            {t('Fermer')}
          </button>
          <button type="button" className="ssf-primary" disabled={busy || !ready} onClick={go}>
            {busy ? t('Collecte…') : t('Collecter')}
          </button>
        </div>
      </div>
      {picking && (
        <div className="theme-app ssf-overlay">
          <FilePickerDialog
            mode="folder"
            title={t('Copier les polices dans…')}
            pickLabel={t('Copier ici')}
            rememberKey="substation-collect-fonts"
            {...(file && inCloud
              ? { start: { space: file.space, path: parentDir(file.path) } }
              : {})}
            onClose={() => setPicking(false)}
            onPick={(picked) => {
              setPicking(false);
              void run({ space: picked.space, dir: picked.dir });
            }}
          />
        </div>
      )}
    </div>,
    document.body,
  );
}
