import { currentLocale, N_, tNow } from './i18n';

const UNITS = [N_('octets'), N_('Ko'), N_('Mo'), N_('Go'), N_('To'), N_('Po')];

/** Taille lisible dans la langue de la personne : « 1,5 Go », « 1.5 GB ». Unités binaires. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${tNow(bytes > 1 ? 'octets' : 'octet')}`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = value >= 100 || Number.isInteger(value) ? 0 : 1;
  return `${value.toLocaleString(currentLocale(), { maximumFractionDigits: digits })} ${tNow(UNITS[unit]!)}`;
}

export const QUOTA_UNITS = [
  { label: 'Mo', bytes: 1024 ** 2 },
  { label: 'Go', bytes: 1024 ** 3 },
  { label: 'To', bytes: 1024 ** 4 },
] as const;

/** Décompose un quota en nombre + unité pour un champ de saisie. */
export function splitQuota(bytes: number): { amount: string; unit: number } {
  for (let i = QUOTA_UNITS.length - 1; i >= 0; i--) {
    const u = QUOTA_UNITS[i]!.bytes;
    if (bytes >= u && Number.isInteger((bytes / u) * 10))
      return { amount: String(bytes / u).replace('.', ','), unit: i };
  }
  return { amount: String(Math.round(bytes / 1024 ** 2)), unit: 0 };
}

/** Lit « 1,5 » + unité ; `undefined` si la saisie n'est pas un nombre positif. */
export function joinQuota(amount: string, unit: number): number | undefined {
  const value = Number(amount.trim().replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * QUOTA_UNITS[unit]!.bytes);
}

/** Date et heure courtes : « 3 déc. 2026, 14:05 ». */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}

/** Navigateur et système devinés depuis l'en-tête User-Agent. */
export function describeUserAgent(ua: string | null): string {
  if (!ua) return tNow('Appareil inconnu');
  const browser = /Firefox\//.test(ua)
    ? 'Firefox'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : /curl|Wget/i.test(ua)
            ? tNow('Ligne de commande')
            : tNow('Navigateur');
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? tNow('{browser} sur {os}', { browser, os }) : browser;
}
