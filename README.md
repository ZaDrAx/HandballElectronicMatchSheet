# Feuille de match électronique de handball

Application Vue 3 + Firebase (Firestore) sans étape de build : des modules ES chargés directement par le navigateur.

## Lancer
Les modules ES ne fonctionnent pas en ouvrant `index.html` directement (`file://`). Il faut un serveur :

    npm start        # ou : python3 -m http.server 8000   puis http://localhost:8000
    npm test         # tests de non-régression (Node ≥ 18, aucun réseau requis)

En production : héberger tout le dossier en HTTPS (GitHub Pages, Firebase Hosting, votre site). `sw.js` doit rester à la racine : il permet d'ouvrir l'application hors ligne après une première visite.

## Carte du code
| Fichier | Rôle |
|---|---|
| `index.html` | Gabarit Vue (écrans : configuration, match, fin de match) |
| `css/styles.css` | Styles (thème « liquid glass », couleurs Cloud Dancer / Strong Cyan / Dusty Lavender) |
| `js/main.js` | Point d'entrée |
| `js/app.js` | État et logique du match : chrono, actions, sanctions, sauvegarde locale/cloud, restauration, signatures |
| `js/effects.js` | Effets réversibles des actions (rend « Annuler » exact) |
| `js/stats.js` | Statistiques par joueur, calculées depuis le journal structuré |
| `js/pdf-report.js` | Génération du PDF officiel |
| `js/assets/logo.js` | Logo du PDF (base64) |
| `js/utils.js`, `js/constants.js` | Utilitaires purs, listes de référence (catégories) |
| `js/vendor.js` | Dépendances externes (Vue, Firebase, Bootstrap) : un seul endroit pour changer de version |
| `js/config/firebase-config.js` | Configuration Firebase (publique ; la sécurité = règles Firestore) |
| `js/error-trap.js` | Bandeau d'erreurs |
| `tests/run.mjs` | Scénarios du plan de test (score, annuler, exclusions, sauvegarde, PDF) |
| `firestore.rules.example` | Exemple de règles de sécurité |

## Principes de conception
- Le **journal** (`logs`) est la source de vérité : chaque ligne porte période, identifiants du tireur/gardien et `fx` (effets réversibles).
- Les exclusions sont des **secondes restantes** décomptées chrono en marche (valables à travers la mi-temps).
- La sauvegarde locale suit chaque changement ; Firestore reçoit le match pendant et après la rencontre.

## Pistes suivantes
Découper `js/app.js` en composables (`useTimer`, `useMatchActions`, `useSync`, `useSignatures`), barre d'actions fixe en saisie, presets de règles par catégorie, suivi du gardien en cage.
