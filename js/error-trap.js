// Affiche les erreurs JavaScript dans le bandeau rouge de la page (cliquer pour fermer)
// ERROR TRAP
const showFatal = (txt) => {
    const el = document.getElementById('error-display');
    if (!el) return;
    el.style.display = 'block';
    el.style.cursor = 'pointer';
    el.textContent = txt + '  (cliquer pour fermer)';
};
const errEl = document.getElementById('error-display');
if (errEl) errEl.addEventListener('click', () => { errEl.style.display = 'none'; });
window.onerror = function (msg, url, lineNo) { showFatal(`Erreur: ${msg} (ligne ${lineNo})`); return false; };
window.addEventListener('unhandledrejection', (e) => {
    console.error(e.reason);
    showFatal('Erreur: ' + ((e.reason && e.reason.message) || e.reason));
});
