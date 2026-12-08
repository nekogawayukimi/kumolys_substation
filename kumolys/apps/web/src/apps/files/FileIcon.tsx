import { extensionOf } from '@kumolys/shared';

/** Couleur et libellé par extension (repris de la maquette). */
const KINDS: Record<string, [string, string]> = {
  psd: ['#3c7bf0', 'PS'],
  svg: ['#c45be0', 'SVG'],
  ai: ['#c45be0', 'AI'],
  doc: ['#4f6ef0', 'W'],
  docx: ['#4f6ef0', 'W'],
  odt: ['#4f6ef0', 'W'],
  xls: ['#2fbf73', 'X'],
  xlsx: ['#2fbf73', 'X'],
  ods: ['#2fbf73', 'X'],
  csv: ['#2fbf73', 'CSV'],
  ppt: ['#ff8a3c', 'P'],
  pptx: ['#ff8a3c', 'P'],
  odp: ['#ff8a3c', 'P'],
  pdf: ['#e44a5c', 'PDF'],
  ass: ['#ffb24c', 'ASS'],
  ssa: ['#ffb24c', 'SSA'],
  srt: ['#ffb24c', 'SRT'],
  vtt: ['#ffb24c', 'VTT'],
  zip: ['#a58a5c', 'ZIP'],
  '7z': ['#a58a5c', '7Z'],
  rar: ['#a58a5c', 'RAR'],
  gz: ['#a58a5c', 'GZ'],
  txt: ['#9aa8bf', 'TXT'],
  md: ['#9aa8bf', 'MD'],
};

function kindOf(name: string, mime: string): [string, string] {
  const ext = extensionOf(name);
  if (KINDS[ext]) return KINDS[ext];
  if (mime.startsWith('image/')) return ['#46c28e', 'IMG'];
  if (mime.startsWith('video/')) return ['#9aa8bf', '▶︎'];
  if (mime.startsWith('audio/')) return ['#8676ff', '♪'];
  return ['#6b7a96', ext.slice(0, 4).toUpperCase() || '·'];
}

export function FileIcon({
  name,
  mime,
  isDir,
  size = 18,
}: {
  name: string;
  mime: string;
  isDir: boolean;
  size?: number;
}) {
  if (isDir) {
    return (
      <svg className="file-icon" width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <path
          d="M2 7a2 2 0 0 1 2-2h6l2 2.5h10a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"
          fill="#5b9cff"
        />
        <path d="M2 10h22v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#7db2ff" />
      </svg>
    );
  }
  const [color, label] = kindOf(name, mime);
  return (
    <span
      className="file-icon file-icon-badge"
      style={{ background: color, width: size, height: size, fontSize: Math.max(7, size * 0.36) }}
      aria-hidden="true"
    >
      {label}
    </span>
  );
}

/** Icône de serveur (« Dossiers serveur » en tête de Personnel). */
export function ServerIcon({ size = 18 }: { size?: number }) {
  return (
    <svg className="file-icon" width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <rect x="3" y="3" width="20" height="9" rx="2" fill="#7db2ff" />
      <rect x="3" y="14" width="20" height="9" rx="2" fill="#5b9cff" />
      <circle cx="7.5" cy="7.5" r="1.4" fill="#1d3b75" />
      <circle cx="7.5" cy="18.5" r="1.4" fill="#1d3b75" />
      <rect x="11.5" y="6.6" width="8" height="1.8" rx="0.9" fill="#1d3b75" />
      <rect x="11.5" y="17.6" width="8" height="1.8" rx="0.9" fill="#1d3b75" />
    </svg>
  );
}

/** Dossier partagé par un groupe (deux silhouettes sur un dossier). */
export function GroupIcon({ size = 18 }: { size?: number }) {
  return (
    <svg className="file-icon" width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <path
        d="M2 7a2 2 0 0 1 2-2h6l2 2h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"
        fill="#5b9cff"
      />
      <path d="M2 10h22v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#7db2ff" />
      <circle cx="10.5" cy="13.5" r="2" fill="#1d3b75" />
      <circle cx="15.5" cy="13.5" r="2" fill="#1d3b75" />
      <path d="M6.8 19.5a3.7 3.7 0 0 1 7.4 0z" fill="#1d3b75" />
      <path d="M11.8 19.5a3.7 3.7 0 0 1 7.4 0z" fill="#1d3b75" />
    </svg>
  );
}
