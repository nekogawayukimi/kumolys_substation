/** Déclenche le téléchargement d'un fichier texte généré côté client (export, §5.2). */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Déclenche le téléchargement d'un fichier binaire déjà sous forme de Blob (capture d'écran
 *  vidéo, §5.3, Ajouté 15/09/2026) — même mécanisme que downloadTextFile ci-dessus (lien <a
 *  download> temporaire), mais sans passer par un encodage texte : downloadTextFile construit
 *  son propre Blob à partir d'une chaîne, ce qui ne convient pas à des données binaires (image
 *  PNG) déjà disponibles sous forme de Blob (issu de canvas.toBlob). */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
