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
| `js/app.js` | Cœur : état partagé (match, équipes, modales, créateur d'équipes) et assemblage des modules ci-dessous |
| `js/use-timer.js` | Chrono (horloge réelle), périodes, exclusions, pause, temps morts |
| `js/use-match-actions.js` | Démarrage du match, buts/sanctions/arrêts, annulation, fin de match, remise à zéro |
| `js/use-sync.js` | Réseau, sauvegarde locale + Firestore, restauration, écran allumé |
| `js/use-signatures.js` | Signatures tactiles (canvas) de la feuille de fin de match |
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

## Architecture des modules
Chaque `use-*.js` exporte des **fonctions de premier niveau** `maFonction(ctx, ...arguments)` (une par action : `processAction`, `saveToDB`, `startBreak`…) et, si besoin, `createXxxState(ctx)` pour son état (valeurs calculées, observateurs). `ctx` est le contexte partagé : état du cœur + état des modules. Les appels entre modules sont de vrais `import` (la chaîne « qui appelle quoi » est visible, notamment pour Graphify). Les variables mutables partagées (connexion, drapeaux de sauvegarde…) vivent dans l'objet `rt`. `app.js` lie chaque fonction au contexte (`const startBreak = (...a) => fn_startBreak(ctx, ...a)`) pour les gabarits.

## Principes de conception
- Le **journal** (`logs`) est la source de vérité : chaque ligne porte période, identifiants du tireur/gardien et `fx` (effets réversibles).
- Les exclusions sont des **secondes restantes** décomptées chrono en marche (valables à travers la mi-temps).
- La sauvegarde locale suit chaque changement ; Firestore reçoit le match pendant et après la rencontre.

## Pistes suivantes
Extraire du cœur le créateur d'équipes et les notes/modales (`use-team-creator.js`), barre d'actions fixe en saisie, presets de règles par catégorie, suivi du gardien en cage.
