import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import tls from 'node:tls';

/**
 * Certificats non reconnus acceptés par la personne (cahier des charges : refus par défaut,
 * acceptation après affichage de l'empreinte, pour cette instance seulement).
 */
export class PinnedCerts {
  private pins: Record<string, string> = {};
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      this.pins = JSON.parse(await readFile(this.file, 'utf8')) as Record<string, string>;
    } catch {
      this.pins = {};
    }
  }

  matches(host: string, fingerprint: string): boolean {
    return this.pins[host.toLowerCase()] === fingerprint;
  }

  async pin(host: string, fingerprint: string): Promise<void> {
    this.pins[host.toLowerCase()] = fingerprint;
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.pins), { mode: 0o600 });
    await rename(tmp, this.file);
  }
}

/** Empreinte SHA-256 (hexadécimal séparé par « : ») d'un certificat PEM. */
export function pemFingerprint(pem: string): string {
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  return colonHex(createHash('sha256').update(der).digest());
}

const colonHex = (b: Buffer) => b.toString('hex').toUpperCase().match(/../g)!.join(':');

/** Lit le certificat présenté par le serveur, sans le valider, pour en montrer l'empreinte. */
export function fetchFingerprint(origin: string): Promise<string> {
  const url = new URL(origin);
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host: url.hostname,
        port: Number(url.port || 443),
        servername: url.hostname,
        rejectUnauthorized: false,
        timeout: 10_000,
      },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        if (!cert?.raw) reject(new Error('Certificat illisible.'));
        else resolve(colonHex(createHash('sha256').update(cert.raw).digest()));
      },
    );
    socket.on('error', reject);
    socket.on('timeout', () => socket.destroy(new Error('Délai dépassé.')));
  });
}
