/**
 * Appels au serveur depuis l'interface reprise de Moetomo : les adresses `/api/xxx`
 * de Moetomo deviennent `/api/v1/substation/xxx` dans Kumolys, avec l'en-tête
 * anti-CSRF exigé pour toute écriture et le cookie de session du bureau.
 */
export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const url = input.startsWith('/api/') ? `/api/v1/substation/${input.slice(5)}` : input;
  const headers = new Headers(init.headers);
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-Kumolys-Request', '1');
  return fetch(url, { ...init, headers, credentials: 'same-origin' });
}
