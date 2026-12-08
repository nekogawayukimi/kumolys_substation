/**
 * Modèles PaddleOCR au format ONNX (conversion RapidOCR, Apache-2.0) : liste, choix selon la
 * langue (même logique que resolve_model_dirs de VideOCR), téléchargement vérifié.
 *
 * Les fichiers sont copiés dans les versions publiées du dépôt (étiquette OCR_RELEASE_TAG) ;
 * si la copie manque, l'app prend le fichier d'origine sur ModelScope. Dans les deux cas
 * l'empreinte SHA-256 est vérifiée avant tout usage.
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PADDLE_LANG_GROUPS, SPACING_LANGUAGES, type OcrModelInfo } from '../../shared/ocr';

export const OCR_RELEASE_TAG = 'ocr-models-1';
const RELEASE_BASE = `https://github.com/nekogawayukimi/kumolys_substation/releases/download/${OCR_RELEASE_TAG}/`;
const MODELSCOPE = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/';

export interface ModelFile {
  id: string;
  group: OcrModelInfo['group'];
  /** Nom du fichier dans la version publiée et dans le cache. */
  file: string;
  /** Repli : chemin sous ModelScope (absent pour les dictionnaires). */
  origin?: string;
  sha256: string;
  /** Taille approximative en octets (affichage avant téléchargement). */
  size: number;
  /** Dictionnaire wordninja : fichier .gz, empreinte du texte décompressé. */
  gzip?: boolean;
}

const MB = 1024 * 1024;

export const MODELS: ModelFile[] = [
  {
    id: 'det-v6-small',
    group: 'det',
    file: 'PP-OCRv6_det_small.onnx',
    origin: 'PP-OCRv6/det/PP-OCRv6_det_small.onnx',
    sha256: '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f',
    size: 9.5 * MB,
  },
  {
    id: 'rec-v6-small',
    group: 'latin',
    file: 'PP-OCRv6_rec_small.onnx',
    origin: 'PP-OCRv6/rec/PP-OCRv6_rec_small.onnx',
    sha256: '6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884',
    size: 20.3 * MB,
  },
  {
    id: 'det-v6-medium',
    group: 'server',
    file: 'PP-OCRv6_det_medium.onnx',
    origin: 'PP-OCRv6/det/PP-OCRv6_det_medium.onnx',
    sha256: '92078b7355007ccfffcd4c8cd441a3afd4538904d06881b29a155e1e679907c2',
    size: 40 * MB,
  },
  {
    id: 'rec-v6-medium',
    group: 'server',
    file: 'PP-OCRv6_rec_medium.onnx',
    origin: 'PP-OCRv6/rec/PP-OCRv6_rec_medium.onnx',
    sha256: 'eef444829dbbe18d7fea59a3f6eb75647518d2b3a9568d27c92e42940204894b',
    size: 80 * MB,
  },
  {
    id: 'det-v5-mobile',
    group: 'det',
    file: 'ch_PP-OCRv5_det_mobile.onnx',
    origin: 'PP-OCRv5/det/ch_PP-OCRv5_det_mobile.onnx',
    sha256: '4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae',
    size: 4.6 * MB,
  },
  {
    id: 'det-v5-server',
    group: 'server',
    file: 'ch_PP-OCRv5_det_server.onnx',
    origin: 'PP-OCRv5/det/ch_PP-OCRv5_det_server.onnx',
    sha256: '0f8846b1d4bba223a2a2f9d9b44022fbc22cc019051a602b41a7fda9667e4cad',
    size: 84 * MB,
  },
  {
    id: 'det-v3-multi',
    group: 'other',
    file: 'multi_PP-OCRv3_det_mobile.onnx',
    origin: 'PP-OCRv4/det/multi_PP-OCRv3_det_mobile.onnx',
    sha256: '5582933662898cd2b4c2eae8a7e5e4fbdff84773711f29db00a1cbd185059001',
    size: 2.4 * MB,
  },
  ...(
    [
      ['latin', 'latin', 7.8, 'b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a'],
      ['korean', 'korean', 13, 'cd6e2ea50f6943ca7271eb8c56a877a5a90720b7047fe9c41a2e541a25773c9b'],
      ['eslav', 'eslav', 7.6, '08705d6721849b1347d26187f15a5e362c431963a2a62bfff4feac578c489aab'],
      [
        'cyrillic',
        'cyrillic',
        7.7,
        '90f761b4bfcce0c8c561c0cb5c887b0971d3ec01c32164bdf7374a35b0982711',
      ],
      ['arabic', 'arabic', 7.6, 'c1192e632d0baa9146ae5b756a0e635e3dc63c1733737ebfd1629e87144e9295'],
      [
        'devanagari',
        'devanagari',
        7.6,
        'd6f0a906580e3fa6b324a318718f1f31f268b6ea8ef985f91c2012a37f52c91e',
      ],
      ['th', 'other', 7.5, 'de541dd83161c241ff426f7ecfd602a0ba77d686cf3ab9a6c255ea82fd08006e'],
      ['el', 'other', 7.4, 'b4368bccd557123c702b7549fee6cd1e94b581337d1c9b65310f109131542b7f'],
      ['ta', 'other', 7.4, 'a42448808b7dea87597336f12438935f40353f1949e8360acd9e06b4da21bfe1'],
      ['te', 'other', 7.4, 'a3690451b50028a09a3316a1274f7c05728151ea3f8fd392696397a7fefcbd92'],
    ] as const
  ).map(([script, group, size, sha256]): ModelFile => ({
    id: `rec-v5-${script}`,
    group,
    file: `${script}_PP-OCRv5_rec_mobile.onnx`,
    origin: `PP-OCRv5/rec/${script}_PP-OCRv5_rec_mobile.onnx`,
    sha256,
    size: size * MB,
  })),
  {
    id: 'rec-v4-ka',
    group: 'other',
    file: 'ka_PP-OCRv4_rec_mobile.onnx',
    origin: 'PP-OCRv4/rec/ka_PP-OCRv4_rec_mobile.onnx',
    sha256: '9c1e186ea1d13cf6c853e57b42d382c3961fdd6acc2409e0d0dc44defc9f152b',
    size: 9 * MB,
  },
  {
    id: 'cls',
    group: 'cls',
    file: 'ch_PP-LCNet_x0_25_textline_ori_cls_mobile.onnx',
    origin: 'PP-OCRv5/cls/ch_PP-LCNet_x0_25_textline_ori_cls_mobile.onnx',
    sha256: '54379ae5174d026780215fc748a7f31910dee36818e63d49e17dc598ecc82df7',
    size: 0.6 * MB,
  },
  // Dictionnaires de wordninja-enhanced (MIT ; données Leipzig Corpora Collection, CC BY).
  ...(
    [
      ['en', '78b80691b57a471189f0203cbb64d8e4e04a14a64c9752ee5d5d6bf5ef4e080d'],
      ['fr', '4456ba61513f0d3d4a1c10c9f98f33b2858387e351b3c1bbe3c3414cba28d84f'],
      ['de', '950aa2f83049fc7080e1b281e943d3447c7ffea859767b2d129d8fd44eddd0ab'],
      ['it', 'b87c4b742f60d446cf761473bbee4f95a046636fea6791e7f51763bda7c72e0c'],
      ['es', 'f38007c376106883695490cbe834e6e3b1dee1fa82c0f4288fdf66729f21aa47'],
      ['pt', '0cac76760793db467f6cc7687fe9c6387d4b73977bb3c4f53a0c7f2e0464f74c'],
    ] as const
  ).map(([lang, sha256]): ModelFile => ({
    id: `spacing-${lang}`,
    group: 'spacing',
    file: `wordninja_${lang}.txt.gz`,
    sha256,
    size: 2.2 * MB,
    gzip: true,
  })),
];

export function modelById(id: string): ModelFile {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`Modèle OCR inconnu : ${id}`);
  return m;
}

export interface ModelChoice {
  det: string;
  rec: string;
  /** Prétraitement de la détection selon la génération du modèle. */
  detVersion: 'v6' | 'v5' | 'v3';
}

const has = (group: readonly string[], lang: string) => group.includes(lang);

/** Modèles pour une langue (resolve_model_dirs de VideOCR). */
export function chooseModels(lang: string, server: boolean): ModelChoice {
  const v6 =
    ['ch', 'chinese_cht', 'en', 'japan'].includes(lang) ||
    (has(PADDLE_LANG_GROUPS.latin, lang) && lang !== 'pi');
  if (v6) {
    return server
      ? { det: 'det-v6-medium', rec: 'rec-v6-medium', detVersion: 'v6' }
      : { det: 'det-v6-small', rec: 'rec-v6-small', detVersion: 'v6' };
  }
  const det = lang === 'ka' ? 'det-v3-multi' : server ? 'det-v5-server' : 'det-v5-mobile';
  const detVersion = lang === 'ka' ? 'v3' : 'v5';
  let rec: string;
  if (has(PADDLE_LANG_GROUPS.latin, lang)) rec = 'rec-v5-latin';
  else if (has(PADDLE_LANG_GROUPS.arabic, lang)) rec = 'rec-v5-arabic';
  else if (has(PADDLE_LANG_GROUPS.eslav, lang)) rec = 'rec-v5-eslav';
  else if (has(PADDLE_LANG_GROUPS.cyrillic, lang)) rec = 'rec-v5-cyrillic';
  else if (has(PADDLE_LANG_GROUPS.devanagari, lang)) rec = 'rec-v5-devanagari';
  else if (['korean', 'th', 'el', 'te', 'ta'].includes(lang)) rec = `rec-v5-${lang}`;
  else if (lang === 'ka') rec = 'rec-v4-ka';
  else throw new Error(`Pas de modèle de reconnaissance pour la langue « ${lang} ».`);
  return { det, rec, detVersion };
}

/** Modèles à avoir pour lancer un travail. */
export function requiredModels(
  lang: string,
  server: boolean,
  angle: boolean,
  spacing: boolean,
): string[] {
  const c = chooseModels(lang, server);
  const ids = [c.det, c.rec];
  if (angle) ids.push('cls');
  const sp = SPACING_LANGUAGES[lang];
  if (spacing && sp) ids.push(`spacing-${sp}`);
  if (spacing && lang === 'ch') ids.push('spacing-en');
  return ids;
}

export type Fetcher = (url: string) => Promise<Response>;

/** Cache des modèles (dossier « ocr-models » du cache de l'app). */
export class ModelStore {
  constructor(
    readonly dir: string,
    private readonly fetcher: Fetcher = (url) => fetch(url),
  ) {}

  pathOf(id: string): string {
    return path.join(this.dir, modelById(id).file);
  }

  async installed(id: string): Promise<boolean> {
    try {
      await stat(this.pathOf(id));
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<OcrModelInfo[]> {
    return Promise.all(
      MODELS.map(async (m) => {
        let size = m.size;
        let installed = false;
        try {
          size = (await stat(this.pathOf(m.id))).size;
          installed = true;
        } catch {
          /* pas téléchargé */
        }
        return { id: m.id, group: m.group, size, installed };
      }),
    );
  }

  async remove(id: string): Promise<void> {
    await rm(this.pathOf(id), { force: true });
  }

  /**
   * Télécharge le modèle s'il manque (copie du dépôt, sinon ModelScope), vérifie l'empreinte,
   * puis le range. `onBytes` reçoit les octets reçus et le total annoncé.
   */
  async ensure(
    id: string,
    onBytes?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    const m = modelById(id);
    const dest = this.pathOf(id);
    if (await this.installed(id)) return dest;
    await mkdir(this.dir, { recursive: true });
    const urls = [RELEASE_BASE + m.file, ...(m.origin ? [MODELSCOPE + m.origin] : [])];
    let lastError: unknown = null;
    for (const url of urls) {
      try {
        await this.download(m, url, dest, onBytes, signal);
        return dest;
      } catch (err) {
        if (signal?.aborted) throw err;
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async download(
    m: ModelFile,
    url: string,
    dest: string,
    onBytes?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await this.fetcher(url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} pour ${url}`);
    const total = Number(res.headers.get('content-length') ?? m.size) || m.size;
    const tmp = `${dest}.part`;
    const hash = createHash('sha256');
    const out = createWriteStream(tmp);
    let done = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        if (signal?.aborted) throw new Error('Arrêté.');
        const { value, done: end } = await reader.read();
        if (end) break;
        if (!m.gzip) hash.update(value);
        done += value.byteLength;
        if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
        onBytes?.(done, total);
      }
      await new Promise<void>((resolve, reject) =>
        out.end((err?: Error | null) => (err ? reject(err) : resolve())),
      );
      if (m.gzip) hash.update(gunzipSync(await readFile(tmp)));
      const digest = hash.digest('hex');
      if (digest !== m.sha256) {
        throw new Error(`Empreinte SHA-256 inattendue pour ${m.file}.`);
      }
      await rename(tmp, dest);
    } catch (err) {
      out.destroy();
      await rm(tmp, { force: true });
      throw err;
    }
  }
}
