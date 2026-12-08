import { previewFamily, registerFontFaces } from '../../../fonts/library';
import type { CatalogFace } from './catalog';

const attachedNames = new WeakMap<Uint8Array, string>();
let counter = 0;

/** Nom CSS pour afficher une police du catalogue dans sa propre forme. */
export function previewCss(face: CatalogFace): string {
  if (typeof document === 'undefined') return 'inherit';
  if (face.font) {
    registerFontFaces([face.font], true);
    return `"${previewFamily(face.font)}", var(--ms-font-ui)`;
  }
  if (face.attachment && typeof FontFace !== 'undefined') {
    let name = attachedNames.get(face.attachment.bytes);
    if (!name) {
      name = `ssf-attached-${++counter}`;
      attachedNames.set(face.attachment.bytes, name);
      const ff = new FontFace(name, face.attachment.bytes.slice().buffer);
      document.fonts.add(ff);
      ff.load().catch(() => undefined);
    }
    return `"${name}", var(--ms-font-ui)`;
  }
  return `"${face.family.replace(/["\\]/g, '')}", var(--ms-font-ui)`;
}
