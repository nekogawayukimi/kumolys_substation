# Politique de signature du code

Kumolys Substation est un logiciel libre (AGPL-3.0-only).

## Windows

Signature de code gratuite fournie par [SignPath.io](https://about.signpath.io), certificat fourni par la [SignPath Foundation](https://signpath.org).

- Seuls les installateurs construits par GitHub Actions à partir de ce dépôt public (`.github/workflows/release.yml`), à partir d'une étiquette de version, sont signés.
- Rôles : auteurs et relecteurs = mainteneurs du dépôt ([nekogawayukimi](https://github.com/nekogawayukimi)) ; approbation de chaque signature = mainteneurs du dépôt.
- Toute contribution passe par une demande de fusion relue par un mainteneur.

## macOS

Signature ad hoc (pas de compte développeur Apple). Au premier lancement : Réglages Système › Confidentialité et sécurité › « Ouvrir quand même ».

## Mises à jour

Chaque version publie `latest.json` (empreintes SHA-512 des installateurs) signé avec une clé Ed25519 dont la partie publique est embarquée dans l'app (`src/main/updates/manifest.ts`). L'app refuse toute mise à jour dont la signature ou l'empreinte ne correspond pas.

## Vie privée

L'app ne transmet aucune donnée à d'autres systèmes en réseau que ceux choisis par la personne (instances Kumolys auxquelles elle se connecte) et GitHub Releases pour rechercher les mises à jour, ce qui peut être désactivé dans Préférences › Mises à jour.
