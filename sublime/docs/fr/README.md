# Guide d'utilisation de Kumolys SubLime

<img src="../images/logo.png" width="64" align="right" alt="">

Ce guide vous accompagne de l'installation à votre premier fichier de sous-titres terminé. Il
décrit l'app pour ordinateur (Windows, macOS, Linux) ; l'app Android fonctionne de la même
façon, sur un seul écran.

**Sommaire :** [Installer](#1-installer) · [Premier projet](#2-votre-premier-projet) ·
[La fenêtre](#3-la-fenêtre) · [Caler](#4-caler-avec-la-forme-donde) ·
[Modifier les lignes](#5-modifier-les-lignes) · [Styles et placement](#6-styles-et-placement) ·
[Outils](#7-outils) · [Enregistrer](#8-enregistrer-et-formats) ·
[Préférences](#9-préférences) · [Raccourcis](#10-raccourcis-clavier) · [Android](#11-android) ·
[Aide](#12-aide)

## 1. Installer

Téléchargez l'installateur de votre système sur la
[page des versions](https://github.com/kumolys/SubLime/releases/latest) :

- **Windows 10 et 11** : lancez `Kumolys-SubLime-…-win-x64.exe` (ou `…-win-arm64.exe`). Si
  SmartScreen signale une app récente, choisissez _Informations complémentaires_ › _Exécuter
  quand même_.
- **macOS** : ouvrez le `.dmg` et glissez Kumolys SubLime dans _Applications_. La première fois,
  clic droit sur l'app › _Ouvrir_, puis _Ouvrir quand même_.
- **Linux** : `.AppImage` (à rendre exécutable), `.deb` (Debian, Ubuntu) ou `.rpm` (Fedora,
  openSUSE).

Kumolys SubLime s'installe à côté de Kumolys Substation : les deux peuvent cohabiter sur le
même ordinateur. Les mises à jour sont proposées dans l'app et vérifiées (signées) avant
l'installation.

## 2. Votre premier projet

<img src="../images/home.jpg" width="800" alt="Accueil">

L'accueil affiche vos **fichiers récents** et les **modèles de projet** :

| Modèle                      | Contenu                                                            |
| --------------------------- | ------------------------------------------------------------------ |
| **Projet vide**             | Réglages par défaut de SubLime : un style Default, couleurs TV.709 |
| Normes françaises animation | 7 styles : italique, haut, panneaux…                               |
| Karaoké                     | Styles romaji + traduction, balises `\k`                           |
| Télévision                  | Charte CSA, 2 lignes                                               |
| Sourds et malentendants     | Une couleur par locuteur                                           |

- **Nouveau projet** (Ctrl+N) part du projet vide ; cliquez sur un modèle pour partir de lui.
- **Ouvrir…** (Ctrl+O) ouvre un fichier `.ass`, `.ssa`, `.srt`, `.vtt`, `.ttml` ou `.dfxp`. Vous
  pouvez aussi déposer un fichier sur la fenêtre, ou double-cliquer dessus dans votre gestionnaire
  de fichiers.
- **Ouvrir…** accepte aussi une vidéo (`.mkv`, `.mp4`, `.m2ts`, `.ts`) ou un fichier `.sup` :
  la fenêtre **Pistes de sous-titres** liste les pistes de la vidéo, en ouvre une ou en extrait
  plusieurs dans le dossier de votre choix. Les pistes PGS (images) peuvent être lues par OCR.
- **Dossiers récents**, dans la barre latérale, liste les dossiers des derniers fichiers ouverts.

Pour ajouter une vidéo, utilisez _Vidéo/Audio › Import vidéo locale_. Dans un fichier
`.ass`, la vidéo, la ligne active et la position de lecture sont gardées dans le fichier : elles
reviennent quand vous le rouvrez.

## 3. La fenêtre

<img src="../images/editor.jpg" width="800" alt="Éditeur">

L'éditeur se compose de panneaux que l'on déplace par leur onglet et que l'on ancre où l'on veut :

- **Vidéo** : l'image avec les sous-titres par-dessus. **[▶]** lit seulement la ligne en cours,
  **▶** continue au-delà, **❚❚** met en pause. Le numéro d'image, à côté du temps, se sélectionne
  et se copie.
- **Forme d'onde** : le son de la vidéo, avec une boîte par ligne. Passez au _Spectrogramme_ si
  vous préférez, et utilisez _Caler sur la voix_ et _Aimant_ (images clés) pour un calage précis.
- **Ligne en cours** : style, acteur, effet, calque, début, fin, durée, marges, CPS (caractères
  par seconde) et le texte.
- **Lignes** : toutes les lignes du fichier. Cliquez pour sélectionner, Maj/Ctrl+clic pour en
  prendre plusieurs, clic droit pour le menu des lignes.

Quatre dispositions sont prêtes dans le menu _Affichage_ : **Classique** (Alt+1), **Calage**
(Alt+2), **Positionnement** (Alt+3) et **Relecture** (Alt+4). Vous pouvez aussi garder les
vôtres.

## 4. Caler avec la forme d'onde

1. Sélectionnez une ligne, puis faites glisser sur la forme d'onde pour marquer son début et sa
   fin.
2. **S** fait entendre la sélection, **R** la ligne telle qu'enregistrée, **Q** / **W** juste
   avant le début / juste après la fin.
3. **G** valide le calage, **Maj+G** valide et passe à la ligne suivante.
4. **B** et **N** placent le début et la fin sur l'image de la vidéo ; **←** et **→** avancent
   d'une image.

Les temps s'affichent en images dès qu'une vidéo est chargée ; on peut basculer entre temps et
images. La colonne CPS passe au rouge quand une ligne est trop rapide à lire.

## 5. Modifier les lignes

- **Ajouter une ligne** sous la sélection, **Dupliquer**, **Supprimer**, **Fusionner** (garder le
  premier texte ou les mettre bout à bout) : boutons au-dessus de la grille ou clic droit.
- **Copier, couper et coller** des lignes entières avec Ctrl+C, Ctrl+X, Ctrl+V ; Ctrl+Maj+V colle
  par-dessus les lignes sélectionnées.
- **Rechercher et remplacer** avec Ctrl+F et Ctrl+R ; décaler les temps avec Ctrl+I.
- **Commentaire** : la ligne reste dans le fichier sans s'afficher.
- **Historique** : les versions précédentes d'une ligne et leur auteur (le nom vient de
  _Préférences › Général_).

## 6. Styles et placement

<img src="../images/asspanel.jpg" width="800" alt="Panneau ASS">

- Le **gestionnaire de styles** règle police, taille, couleurs, contours et marges de chaque
  style.
- Le **panneau ASS** (Ctrl+Maj+A, ou le bouton _Panneau ASS_) place le texte sans écrire de
  balises : faites glisser le texte sur la vidéo, tournez-le, changez sa taille, choisissez
  l'alignement, la police et les couleurs. Pour la ligne en cours, la sélection ou tout un style.
- **Polices** : SubLime utilise les polices installées sur l'ordinateur et celles intégrées au
  fichier. Un avertissement signale une police absente ; _Collecter les polices_ réunit toutes
  les polices du projet pour le livrer complet.

## 7. Outils

Tous les outils tournent sur votre ordinateur ; vos fichiers ne partent nulle part, sauf si vous
choisissez la traduction par IA.

- **Correcteur** (F7 pour la faute suivante) : orthographe, grammaire et typographie en français,
  anglais, espagnol et italien, avec votre dictionnaire.
- **Transcription Whisper** : crée des lignes calées à partir des paroles de la vidéo. Choisissez
  un modèle dans _Préférences › Whisper_ ; il est téléchargé une seule fois.
- **OCR des sous-titres incrustés** : tracez une ou deux zones sur la vidéo, choisissez la langue,
  et SubLime lit le texte incrusté en nouvelles lignes.
- **Traduction par IA** : saisissez votre clé d'API dans _Préférences › Traduction IA_ (elle est
  gardée dans le trousseau du système), puis traduisez les lignes sélectionnées.

## 8. Enregistrer et formats

- **Enregistrer** avec Ctrl+S (ou F2). Une copie de secours est gardée pendant le travail : un
  arrêt imprévu ne fait pas perdre vos modifications.
- **Enregistrer sous…** pour changer de nom ou de format : ASS, SSA, SRT, WebVTT, TTML2 ; export
  en XML (USF) et en texte brut.
- Les fichiers `.ass` commencent par `; Script generated by Kumolys SubLime` suivi de la version.

## 9. Préférences

Ouvrez les _Préférences_ depuis le menu _Fichier_ (Windows, Linux), le menu _Kumolys SubLime_
(macOS) ou le bouton en bas de l'accueil.

| Section                       | Rôle                                                        |
| ----------------------------- | ----------------------------------------------------------- |
| Général                       | Votre nom d'auteur                                          |
| Polices                       | Sources des polices                                         |
| Projet dans les fichiers .ass | Ce qui est écrit dans la section projet des fichiers `.ass` |
| Vidéo et FFmpeg               | Décodage, accélération matérielle, copies vidéo             |
| Whisper                       | Modèles de transcription et accélération                    |
| OCR des sous-titres           | Modèles d'OCR                                               |
| Traduction IA                 | Fournisseur, modèle et clé d'API                            |
| Correcteur                    | Moteur intégré et ses langues                               |
| Mises à jour                  | Vérification et installation automatiques                   |

La langue de l'interface se choisit dans _Affichage › Langue_ (15 langues).

## 10. Raccourcis clavier

| Touches         | Action                                 |
| --------------- | -------------------------------------- |
| Ctrl+N / Ctrl+O | Nouveau / Ouvrir                       |
| Ctrl+S, F2      | Enregistrer                            |
| Ctrl+Z / Ctrl+Y | Annuler / Rétablir                     |
| Espace          | Lire la sélection                      |
| S / R           | Lire la sélection de calage / la ligne |
| Q / W           | Lire avant le début / après la fin     |
| G / Maj+G       | Valider le calage / valider et passer  |
| B / N           | Début / fin sur l'image de la vidéo    |
| ← / →           | Image précédente / suivante            |
| ↑ / ↓, Z / X    | Ligne précédente / suivante            |
| Ctrl+F / Ctrl+R | Rechercher / Rechercher et remplacer   |
| Ctrl+I          | Décaler les temps                      |
| Alt+1 … Alt+4   | Dispositions                           |
| Ctrl+Maj+A      | Panneau ASS                            |
| F7              | Faute suivante du correcteur           |

Chaque raccourci se change dans _Affichage › Raccourcis clavier…_, avec des profils et l'import
d'un `hotkey.json` existant.

## 11. Android

Installez `kumolys-sublime-….apk` depuis les versions `android-v…` (autorisez _Installer des
applis inconnues_). Sur téléphone, l'éditeur passe en une colonne : vidéo et forme d'onde en
haut, lignes en cartes, et un écran _Ligne N_ pour modifier une ligne. Sur tablette, la
disposition est celle de l'ordinateur. Les fichiers s'ouvrent depuis l'appareil
(Téléchargements, Documents, carte SD) ; le correcteur n'est pas disponible sur Android.

## 12. Aide

- _Aide › Signaler un problème_ ouvre un nouveau ticket sur GitHub.
- _Aide › À propos de Kumolys SubLime_ affiche la version, les licences et le code source.

Kumolys SubLime est un logiciel libre et open source développé par le groupe Kumolys, en
partenariat avec [Yuzuki](https://www.yuzuki.tv).
