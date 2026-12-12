// Détecte les variables non définies (le risque principal lors d'un découpage de code). Lancer : npx eslint js
export default [
  {
    files: ['js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022, sourceType: 'module',
      globals: { window: 'readonly', document: 'readonly', navigator: 'readonly', localStorage: 'readonly', location: 'readonly', fetch: 'readonly',
                 AbortController: 'readonly', Image: 'readonly', alert: 'readonly', confirm: 'readonly', prompt: 'readonly', console: 'readonly',
                 setTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', clearTimeout: 'readonly' }
    },
    rules: { 'no-undef': 'error', 'no-unused-vars': 'warn' }
  }
];
