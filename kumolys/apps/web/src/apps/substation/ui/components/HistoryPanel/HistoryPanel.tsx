import type { SubtitleLine } from '@kumolys/subtitle-core';
import { getLanguage } from '../../lib/language';
import { t, useT } from '../../lib/i18n';

interface Props {
  line: SubtitleLine | null;
}

// Locale ICU utilisée pour l'horodatage (toLocaleString), alignée sur la langue d'interface
// active plutôt que figée en 'fr-FR' (§5.17) — voir lib/language.ts pour les codes de langue.
const LOCALE_BY_LANGUAGE: Record<string, string> = {
  fr: 'fr-FR',
  en: 'en-US',
  ja: 'ja-JP',
  ru: 'ru-RU',
  es: 'es-ES',
  hi: 'hi-IN',
  pt: 'pt-PT',
  it: 'it-IT',
  // Le latin n'a pas de code pays ISO 3166 standard ni de données CLDR : `toLocaleString('la')`
  // ne lève pas d'erreur mais se replie silencieusement sur le format de la locale par défaut du
  // navigateur (non garanti = français). Choix délibéré de conserver 'la' comme étiquette malgré
  // tout (correcte sémantiquement), plutôt qu'un faux code pays, en attendant un éventuel support
  // CLDR futur.
  la: 'la',
  // Distinction par script (Hans/Hant), pas par pays : le chinois simplifié est utilisé en
  // Chine continentale, à Singapour et en Malaisie, le traditionnel à Taïwan, Hong Kong et Macao.
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  // ko-KP plutôt que ko-KR : test Node (Intl.DateTimeFormat.supportedLocalesOf) confirme que
  // les deux sont pleinement supportées par ICU et produisent un horodatage strictement
  // identique formatage — puisque le choix est gratuit (aucune perte de clarté ni de
  // compatibilité), il honore directement la préférence nord-coréenne demandée par
  // l'utilisateur en cas d'ex æquo avec le sud (voir strings/ko.ts).
  ko: 'ko-KP',
  de: 'de-DE',
  pl: 'pl-PL',
  nl: 'nl-NL',
  th: 'th-TH',
  vi: 'vi-VN',
  // Brutocollinus (Ajouté 15/11/2026) : pas de locale ICU (un tag `x-` seul ferait lever une
  // RangeError à toLocaleString) — horodatage au format français.
  'x-hilichurl': 'fr-FR',
};

/** Extrait un texte affichable d'une valeur before/after quand elle représente le texte de la
 * ligne : soit directement une chaîne (voir commitText dans LineEditor et les transformations de
 * la Boîte à outils, toutes alignées sur cette forme le 13/09/2026), soit un objet portant un
 * champ `text` (ex. Baguettisation, qui combine texte + marge + style dans un même before/after). */
function extractText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'text' in (value as Record<string, unknown>)) {
    const text = (value as Record<string, unknown>).text;
    if (typeof text === 'string') return text;
  }
  return null;
}

function renderPrimitive(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? t('historyPanel.yes') : t('historyPanel.no');
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

/** Rendu compact d'une valeur before/after qui n'est pas un texte de ligne (timing, marges,
 * acteur, style, commentaire...) — affiche chaque champ de l'objet, ou la valeur brute. */
function renderGeneric(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'object') return renderPrimitive(value);
  return Object.entries(value as Record<string, unknown>)
    .map(([key, v]) => `${key} : ${renderPrimitive(v)}`)
    .join(', ');
}

export function HistoryPanel({ line }: Props) {
  const tr = useT();
  if (!line) return null;

  if (line.history.length === 0) {
    return (
      <p style={{ padding: 8, margin: 0, fontSize: 12, color: 'var(--ms-text-muted)' }}>
        {tr('historyPanel.noHistory')}
      </p>
    );
  }

  const locale = LOCALE_BY_LANGUAGE[getLanguage()] ?? 'en-US';

  return (
    <div style={{ padding: 8, fontSize: 12 }}>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {line.history.map((h) => {
          const beforeText = extractText(h.before);
          const afterText = extractText(h.after);
          const hasText = beforeText !== null || afterText !== null;
          return (
            <li key={h.id} style={{ borderBottom: '1px solid var(--ms-border)', padding: '6px 0' }}>
              <div style={{ color: 'var(--ms-text-muted)' }}>
                {new Date(h.timestamp).toLocaleString(locale)} — {h.author} — {h.field}
              </div>
              {h.note && <div>{h.note}</div>}
              {/* Avant/après exact de la ligne (Ajouté 13/09/2026, sur demande) — jusqu'ici
                  enregistré dans l'historique mais jamais affiché. Texte en évidence (avant
                  barré, après en clair) ; les autres champs (timing, marges, acteur, style,
                  commentaire...) en rendu compact « champ : valeur ». */}
              {hasText ? (
                <div
                  style={{
                    marginTop: 4,
                    display: 'grid',
                    gap: 2,
                    fontFamily: 'var(--ms-font-mono)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  <div>
                    <span style={{ color: 'var(--ms-text-muted)' }}>
                      {tr('historyPanel.before')}{' '}
                    </span>
                    <span style={{ color: 'var(--ms-text-muted)', textDecoration: 'line-through' }}>
                      {beforeText || tr('historyPanel.empty')}
                    </span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ms-text-muted)' }}>
                      {tr('historyPanel.after')}{' '}
                    </span>
                    <span>{afterText || tr('historyPanel.empty')}</span>
                  </div>
                </div>
              ) : (
                <div style={{ marginTop: 4, color: 'var(--ms-text-muted)' }}>
                  {tr('historyPanel.genericChange', {
                    before: renderGeneric(h.before),
                    after: renderGeneric(h.after),
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
