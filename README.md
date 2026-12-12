# Feuille de match électronique de handball

Application Vue 3 + Firebase (Firestore) sans étape de build : des modules ES chargés directement par le navigateur.

## Lancer
Les modules ES ne fonctionnent pas en ouvrant `index.html` directement (`file://`). Il faut un serveur :

    npm start        # ou : python3 -m http.server 8000   puis http://localhost:8000
    npm test         # tests unitaires par module + test d'intégration (Node ≥ 22, aucun réseau requis)
    npm run lint     # détecte les variables non définies (après `npm install`)
    npm run format   # mise en forme (prettier)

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
| `tests/*.test.mjs` | Tests unitaires par module (importent directement les fonctions : `timer`, `actions`, `sync`, `stats`, `effects`, `pdf`, `utils`) |
| `tests/_env.mjs`, `loader.mjs`, `vendor.shim.mjs` | Environnement simulé (navigateur, Vue, Firebase) ; `js/vendor.js` est redirigé vers la simulation |
| `tests/run.mjs` | Test d'intégration : scénarios complets du plan de test (score, annuler, exclusions, sauvegarde, PDF) |
| `firestore.rules.example` | Exemple de règles de sécurité |

## Architecture des modules
Chaque `use-*.js` exporte des **fonctions de premier niveau** `maFonction(ctx, ...arguments)` (une par action : `processAction`, `saveToDB`, `startBreak`…) et, si besoin, `createXxxState(ctx)` pour son état (valeurs calculées, observateurs). `ctx` est le contexte partagé : état du cœur + état des modules. Les appels entre modules sont de vrais `import` (la chaîne « qui appelle quoi » est visible, notamment pour Graphify). Les variables mutables partagées (connexion, drapeaux de sauvegarde…) vivent dans l'objet `rt`. `app.js` lie chaque fonction au contexte (`const startBreak = (...a) => fn_startBreak(ctx, ...a)`) pour les gabarits.

## Principes de conception
- Le **journal** (`logs`) est la source de vérité : chaque ligne porte période, identifiants du tireur/gardien et `fx` (effets réversibles).
- Les exclusions sont des **secondes restantes** décomptées chrono en marche (valables à travers la mi-temps).
- La sauvegarde locale suit chaque changement ; Firestore reçoit le match pendant et après la rencontre.

## Pistes suivantes
Extraire du cœur le créateur d'équipes et les notes/modales (`use-team-creator.js`), barre d'actions fixe en saisie, presets de règles par catégorie, suivi du gardien en cage.

## Graphify : ce qu'il voit et ce qu'il ne voit pas
Graphify indexe les définitions de premier niveau et les appels directs entre elles (`graphify_callers`, `graphify_impact`, `graphify_tests_for`). Zones aveugles connues :
- les appels faits **dans des fonctions anonymes** (`setTimeout(() => …)`, `watch(…)`, `onMounted(…)`) ne sont pas reliés ; ex. `scheduleSave` → `saveToDB` n'apparaît pas ;
- `js/app.js` appelle les fonctions des modules par des raccourcis liés au contexte (`const saveToDB = (...a) => fn_saveToDB(appCtx, ...a)`) : ces appels n'apparaissent pas non plus ;
- le gabarit `index.html` n'est pas analysé.
Pour une modification importante, croiser le résultat de Graphify avec une recherche de texte du nom de la fonction.

## Conventions
- Toute nouvelle action = une **fonction exportée de premier niveau** `nom(appCtx, ...)` dans le module concerné, avec son test unitaire.
- Les fonctions qui n'ont pas besoin du contexte n'en reçoivent pas (`sortNumeric`, `formatSuspensionTime`…).
