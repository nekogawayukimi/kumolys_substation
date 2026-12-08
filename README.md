# Kumolys Substation

Éditeur de sous-titres pour ordinateur (macOS, Windows, Linux) et Android, compagnon de [Kumolys](https://github.com/nekogawayukimi/kumolys). Version 1.1.0, numérotée indépendamment de Kumolys.

> Projet en cours de construction : ce dépôt reçoit le code au fur et à mesure.

## Ce que fait l'application

- Ouvre et enregistre les fichiers **ASS, SRT, VTT et TTML2** de l'ordinateur.
- Se connecte à une **instance Kumolys** : ouverture et **co-édition en temps réel** des fichiers personnels, de groupe, partagés et des dossiers serveur. Une connexion à une instance au moins tous les 6 mois est nécessaire pour utiliser l'application.
- Lecteur vidéo avec **FFmpeg embarqué** (H.264, H.265, AV1, VP9, AC-3, DTS, Opus, AAC, PCM, MP4) et forme d'onde.
- **Whisper en local**, avec la puissance de l'ordinateur, pour la transcription.
- **Traduction par IA**, la clé d'API étant gardée dans le trousseau du système.
- **Panneaux déplaçables** (dispositions Classique, Calage, Positionnement, Relecture) et **panneau ASS** de positionnement interactif sur la vidéo.
- Raccourcis de Moetomo et d'Aegisub, personnalisables (profils, import de `hotkey.json`).

## Installation

Les installateurs seront publiés dans les _Releases_ de ce dépôt.

- **macOS** : l'application n'est pas signée par un compte développeur Apple. Au premier lancement, ouvrez-la par clic droit › Ouvrir, puis « Ouvrir quand même ».
- **Windows** et **Linux** : installateurs classiques.
- Les mises à jour automatiques sont signées (Ed25519) et vérifiées avant installation.

## Licence

Le code est publié sous licence **GNU Affero General Public License v3.0 uniquement** (AGPL-3.0-only), voir [LICENSE](LICENSE).

Le nom **Kumolys**, le nom **Kumolys Substation** et leurs logos sont des marques protégées : la licence du code ne donne aucun droit sur elles, voir [TRADEMARK.md](TRADEMARK.md).

Les contributions sont acceptées après signature de l'accord de contribution, voir [CONTRIBUTING.md](CONTRIBUTING.md) et [CLA.md](CLA.md).

---

**English.** Kumolys Substation is a desktop (macOS, Windows, Linux) and Android subtitle editor for Kumolys. It opens local ASS/SRT/VTT/TTML2 files and co-edits files stored on a Kumolys instance. Code licensed under AGPL-3.0-only; the Kumolys names and logos are trademarks (see TRADEMARK.md). Contributions require signing the CLA.

## Développement

```sh
npm install
npm run sync -- ../kumolys   # copie l’interface de Substation depuis un clone de Kumolys
npm run dev       # lance l'app avec rechargement
npm run typecheck && npm test
npm run build
```

Le dossier `kumolys/` est une copie synchronisée du code de Kumolys (voir `kumolys/SYNC.json`
pour le commit d'origine) : ne pas le modifier à la main, faire la modification dans Kumolys
puis relancer `npm run sync`.
