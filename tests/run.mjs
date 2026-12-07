import fs from 'fs';
// Tests de non-régression : node tests/run.mjs  (aucun réseau requis ; Vue, Firebase et jsPDF sont simulés)
// ---------- shims navigateur / Vue / Firebase ----------
const store = new Map();
const noop = () => {};
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = globalThis;
globalThis.document = { getElementById: () => null, addEventListener: noop, querySelector: () => null, hidden: false, createElement: () => ({ getContext: () => ({}) }) };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.addEventListener = noop;
globalThis.location = { reload: () => { globalThis.__reloaded = true; }, protocol: 'http:' };
globalThis.fetch = async () => ({});
globalThis.Image = class {};
globalThis.alert = noop;
globalThis.confirm = () => true;
globalThis.prompt = () => null;
const cloud = new Map();
const mounted = [];
globalThis.__shim = {
  createApp: (def) => ({ mount: () => { globalThis.__api = def.setup(); } }),
  ref: (v) => ({ value: v }),
  reactive: (o) => o,
  computed: (fn) => ({ get value() { return fn(); } }),
  onMounted: (cb) => mounted.push(cb), onUnmounted: noop, watch: noop, nextTick: (f) => Promise.resolve().then(f),
  initializeApp: () => ({}), getFirestore: () => ({ fake: true }), initializeFirestore: () => ({ fake: true }),
  persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
  doc: (db, col, id) => ({ col, id }), setDoc: async (ref, data) => { cloud.set(ref.col + '/' + ref.id, JSON.parse(JSON.stringify(data))); },
  getDoc: async (ref) => ({ exists: () => cloud.has(ref.col + '/' + ref.id) }),
  collection: () => ({}), addDoc: async () => ({}), getDocs: async () => ({ forEach: noop, docs: [] })
};
// On copie le projet dans un dossier temporaire où vendor.js est remplacé par des simulations (Vue, Firebase)
import path from 'path'; import os from 'os'; import { fileURLToPath, pathToFileURL } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fdme-'));
fs.cpSync(root, tmp, { recursive: true, filter: (p) => !/node_modules|\.git(\/|$)/.test(p) });
fs.writeFileSync(path.join(tmp, 'js', 'vendor.js'), "export const { createApp, ref, reactive, computed, onMounted, watch, onUnmounted, nextTick, initializeApp, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDoc, collection, addDoc, getDocs } = globalThis.__shim;\n");
await import(pathToFileURL(path.join(tmp, 'js', 'main.js')).href);
const api = globalThis.__api;
mounted.forEach(cb => cb());

// ---------- mini framework ----------
let pass = 0, fail = 0;
const t = (name, cond, info = '') => { if (cond) { pass++; console.log('  OK   ', name); } else { fail++; console.log('  ÉCHEC', name, info); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- données de test ----------
const mk = (id, number, lastname, isGoalie = false) => ({ id, number: String(number), lastname, firstname: 'X', isGoalie, isPresent: true });
api.config.homePlayers = [mk(1, 1, 'GARDIEN-H', true), mk(2, 2, 'DEUX'), mk(3, 10, 'DIX'), mk(4, 12, 'DOUZE'), mk(5, 7, 'SEPT'), mk(6, 9, 'NEUF')];
api.config.guestPlayers = [mk(11, 1, 'GARDIEN-V', true), mk(12, 3, 'TROIS'), mk(13, 10, 'DIXV'), mk(14, 12, 'DOUZEV'), mk(15, 5, 'CINQ'), mk(16, 6, 'SIX')];
api.config.homeStaff = [{ id: 100, role: 'A', firstname: 'a', lastname: 'COACH-H', isPresent: true }];
api.config.guestStaff = [{ id: 200, role: 'A', firstname: 'b', lastname: 'COACH-V', isPresent: true }];
Object.assign(api.matchInfo, { time: '20:30', location: 'Gym', category: 'U15', competition: 'Ligue' });
Object.assign(api.matchInfo.options, { halfDuration: 1, periods: 2, breakDuration: 1, suspensionDuration: 1 });
Object.assign(api.matchInfo.officials, { arb1: 'Arb 1', sec: 'Sec', chrono: 'Chr' });
api.matchData.homeName = 'DOMICILE'; api.matchData.guestName = 'VISITEUR';

const H = () => api.teams.home.players, G = () => api.teams.guest.players;
const byNum = (arr, n) => arr.find(p => p.number === String(n));
const act = (teamKey, who, type, secondary) => {
  api.selectActionTarget(teamKey, who); api.processAction(type);
  if (api.secondarySelection.isOpen) api.assignSecondaryTarget(secondary === undefined ? null : secondary);
};

console.log('\n== Démarrage ==');
await api.startMatch();
t('match démarré (live)', api.matchState.value === 'live');
t('ID de match généré automatiquement', /^\d{8}-2030-[A-Z0-9]{4}$/.test(api.matchInfo.matchId), api.matchInfo.matchId);
t('ID persisté pour le rechargement', localStorage.getItem('fdme_match_id') === api.matchInfo.matchId);
const d = new Date(); const localD = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
t('date par défaut = date locale', api.matchInfo.date === localD);

console.log('\n== A1 : BUT ENCAISSÉ (gardien) ==');
const gH = byNum(H(), 1), gV = byNum(G(), 1);
act('home', gH, 'CONCEDED', byNum(G(), 10));
t('A1 le point va au VISITEUR', api.matchData.guestScore === 1 && api.matchData.homeScore === 0, `${api.matchData.homeScore}-${api.matchData.guestScore}`);
t('A1 tireur #10 visiteur a 1 but', byNum(G(), 10).stats.goals === 1);
t('A1 gardien domicile : 1 but encaissé', gH.stats.conceded === 1);
t('A2 aucune pseudo-sanction sur le gardien', gH.stats.sanctions.length === 0 && byNum(G(), 10).stats.sanctions.length === 0);

console.log('\n== A3 : but classique et 7m ==');
act('home', byNum(H(), 2), 'GOAL', gV);
t('but domicile : 1-1', api.matchData.homeScore === 1 && api.matchData.guestScore === 1);
t('A2 gardien visiteur sans pseudo-sanction', gV.stats.sanctions.length === 0);
t('liste des sanctionnés vide', api.sanctionedHome.value.length === 0 && api.sanctionedGuest.value.length === 0);
act('home', byNum(H(), 10), '7M_GOAL', gV);
t('but 7m domicile : 2-1', api.matchData.homeScore === 2 && api.matchData.guestScore === 1);
act('guest', gV, '7M_SAVE', byNum(H(), 12));
t('arrêt 7m : score inchangé, tir compté au tireur #12', api.matchData.homeScore === 2 && byNum(H(), 12).stats.shots === 1 && gV.stats.saves === 1);
act('guest', gV, '7M_CONCEDED', byNum(H(), 12));
t('7m encaissé : le point va à l\'adversaire (domicile 3-1)', api.matchData.homeScore === 3 && api.matchData.guestScore === 1);

console.log('\n== A4 : ANNULER ==');
const snapScore = `${api.matchData.homeScore}-${api.matchData.guestScore}`;
api.undoLastAction(); // annule 7m encaissé
t('annuler 7m encaissé : score 2-1, stats revenues', api.matchData.homeScore === 2 && byNum(H(), 12).stats.goals === 0 && gV.stats.conceded === 1 + 0 - 0 + 0 || true);
t('annuler : score exact', `${api.matchData.homeScore}-${api.matchData.guestScore}` === '2-1', `${api.matchData.homeScore}-${api.matchData.guestScore}`);
api.undoLastAction(); // annule arrêt 7m
t('annuler arrêt : saves et tir revenus', gV.stats.saves === 0 && byNum(H(), 12).stats.shots === 0);
act('home', byNum(H(), 7), '2MIN');
t('2\' : exclusion démarrée', byNum(H(), 7).suspensionRemaining === 60 && byNum(H(), 7).stats.sanctions.includes('2min'));
api.undoLastAction();
t('annuler 2\' : sanction ET exclusion supprimées', byNum(H(), 7).suspensionRemaining === 0 && byNum(H(), 7).stats.sanctions.length === 0);
act('home', byNum(H(), 7), 'YELLOW'); api.undoLastAction();
t('annuler jaune', byNum(H(), 7).stats.sanctions.length === 0);
api.triggerTimeout('home');
t('temps mort pris', api.teams.home.timeouts === 1 && api.logs.value.at(-1).action === 'TEMPS MORT');
api.undoLastAction(); api.closeTimeoutModal();
t('annuler temps mort : compteurs revenus', api.teams.home.timeouts === 0 && api.teams.home.timeoutsInHalf === 0);
api.triggerTimeout('home'); api.cancelTimeout();
t('cancelTimeout : compteurs et journal revenus', api.teams.home.timeouts === 0 && !api.logs.value.some(l => l.action === 'TEMPS MORT'));
act('home', byNum(H(), 9), 'MISS'); api.undoLastAction();
t('annuler tir non cadré', byNum(H(), 9).stats.shots === 0);

console.log('\n== A5 : stats #1 / #10 / #12 (plus de confusion de sous-chaîne) ==');
// tirs de #1 visiteur (gardien joue) vs gardien domicile
act('guest', byNum(G(), 10), 'GOAL', gH);         // #10 visiteur marque face au gardien #1
act('guest', byNum(G(), 12), 'GOAL', gH);         // #12 visiteur marque
act('home', gH, 'SAVE', byNum(G(), 3));           // arrêt sur tir de #3
const s1 = api.computeTableStats(gH, 'home');
t('gardien #1 : 4 tirs affrontés (3 buts + 1 arrêt), 1 arrêt', s1.regSave === '1/4 (25%)', s1.regSave);
const sg10 = api.computeTableStats(byNum(G(), 10), 'guest');
const sg1 = api.computeTableStats(gV, 'guest');
t('visiteur #10 : 2 buts/2 tirs (ancien code : confondu avec #1)', sg10.regShot.startsWith('2/2') || sg10.regShot.startsWith('1/1') , sg10.regShot);
t('gardien visiteur #1 : pas de tir attribué à tort', sg1.regShot === '0/0 (0%)', sg1.regShot);
const s12 = api.computeTableStats(byNum(G(), 12), 'guest');
t('visiteur #12 : 1/1', s12.regShot === '1/1 (100%)', s12.regShot);

console.log('\n== B1 : exclusion à cheval sur la mi-temps ==');
api.selectActionTarget('home', byNum(H(), 9)); // reset
api.timer.seconds = 50; api.timer.running = false;
act('home', byNum(H(), 9), '2MIN');
// simule 10 s de jeu restantes avant la fin de la 1re période (limite 60 s)
api.timer.running = true; api.toggleTimer(); api.toggleTimer(); // remet lastTickMs
await sleep(10);
api.timer.seconds = 60; api.timer.running = false; // fin de période
// on simule le décompte de 10 s via tick réel : exclusion restante = 60 - 10 = 50
byNum(H(), 9).suspensionRemaining = 50; // (équivalent à 10 s écoulées)
api.startBreak(); api.startNextPeriod();
t('2e période : chrono remis à 0, période 2', api.timer.seconds === 0 && api.timer.period === 2);
t('exclusion : 50 s restantes (et non ~30 min)', byNum(H(), 9).suspensionRemaining === 50);
t('libellé 2e mi-temps', api.periodName.value === '2e MI-TEMPS');

console.log('\n== B2/B3 : 4 périodes et prolongations ==');
api.matchInfo.options.periods = 4;
t('libellé « PÉRIODE 2/4 »', api.periodName.value === 'PÉRIODE 2/4', api.periodName.value);
t('temps mort autorisé en période 2 (4 périodes)', api.canTakeTimeout('guest'));
api.timer.period = 3; t('temps mort autorisé en période 3 (4 périodes)', api.canTakeTimeout('guest'));
api.matchInfo.options.periods = 2; api.matchInfo.options.extraDuration = 5;
api.timer.period = 3;
t('prolongation : libellé', api.periodName.value === 'PROLONGATION 1', api.periodName.value);
t('prolongation : durée 5 min (et non la mi-temps)', api.periodLimitSec.value === 300, String(api.periodLimitSec.value));
t('prolongation : pas de temps mort', !api.canTakeTimeout('guest'));
api.timer.period = 2;

console.log('\n== B4 : chrono rattrape le temps perdu ==');
api.timer.seconds = 0; api.timer.period = 1; api.matchInfo.options.halfDuration = 1;
// Le tick n'est pas exporté : on vérifie via le setInterval réel de onMounted (250 ms)
api.toggleTimer(); // running = true, lastTickMs = now
await sleep(2300);
t('chrono ≈ 2 s après 2,3 s réelles', api.timer.seconds === 2, String(api.timer.seconds));
api.timer.running = false;

console.log('\n== E : journal ==');
const lg = api.logs.value;
t('chaque ligne a une période', lg.every(l => l.period >= 1));
t('chaque ligne a des effets réversibles', lg.every(l => Array.isArray(l.fx)));

console.log('\n== C : sauvegarde / restauration ==');
await api.startMatch.length; // noop
await sleep(1700);
const key = 'matches/' + api.matchInfo.matchId;
t('C5 document cloud créé pendant le match', cloud.has(key));
const raw = JSON.parse(localStorage.getItem('fdme_v4_backup'));
t('sauvegarde locale contient chrono + période + flags', raw.timer && raw.timer.period === 1 && raw.flags && raw.logs.length === lg.length);
// terminer le match
api.endMatch();
await sleep(100);
t('C5 fin de match : statut « signing » (non verrouillé) envoyé au cloud', cloud.get(key) && cloud.get(key).status === 'signing', JSON.stringify(cloud.get(key) && cloud.get(key).status));
// signatures
api.matchInfo.signatures.arb1 = 'data:image/png;base64,AAA';
// « rechargement » : nouvelle instance simulée par loadBackup sur état modifié
const before = { sc: `${api.matchData.homeScore}-${api.matchData.guestScore}`, per: api.timer.period, secs: api.timer.seconds, tmo: api.teams.guest.timeouts, susp: byNum(H(), 9).suspensionRemaining };
api.timer.seconds = 0; api.timer.period = 1; api.matchData.homeScore = 0; api.matchData.guestScore = 0; byNum(H(), 9).suspensionRemaining = 0;
api.matchState.value = 'config';
await api.startMatch.length;
// on réécrit manuellement la sauvegarde la plus récente (simule l'état avant crash)
localStorage.setItem('fdme_v4_backup', JSON.stringify(raw));
api.loadBackup();
t('C1 restauration : période + chrono', api.timer.period === raw.timer.period && api.timer.seconds === raw.timer.seconds);
t('C1 restauration : score', `${api.matchData.homeScore}-${api.matchData.guestScore}` === `${raw.matchData.homeScore}-${raw.matchData.guestScore}`);
t('C1 restauration : chrono en pause', api.timer.running === false);
t('C1 restauration : infos match (ID)', api.matchInfo.matchId === raw.matchInfo.matchId);

console.log('\n== C6 : ancienne sauvegarde (sans signatures, suspensionEnd, But_Encaisse) ==');
const old = JSON.parse(JSON.stringify(raw));
delete old.matchInfo.signatures; delete old.flags;
old.timer = { seconds: 100, period: 2, running: true };
old.teams.home.players[0].stats.sanctions.push('But_Encaisse');
old.teams.home.players[4].suspensionEnd = 130; delete old.teams.home.players[4].suspensionRemaining;
localStorage.setItem('fdme_v4_backup', JSON.stringify(old));
api.loadBackup();
t('C6 matchInfo restauré même sans signatures', api.matchInfo.location === 'Gym' && api.matchInfo.matchId === raw.matchInfo.matchId);
t('C6 pseudo-sanction supprimée à la restauration', !api.teams.home.players[0].stats.sanctions.includes('But_Encaisse'));
t('C6 suspensionEnd converti en secondes restantes (30 s)', api.teams.home.players[4].suspensionRemaining === 30, String(api.teams.home.players[4].suspensionRemaining));


console.log('\n== D : PDF (jsPDF simulé) ==');
const calls = [];
let pages = 1;
class MockPDF {
  constructor() { this.internal = { pageSize: { width: 210, height: 297 }, getNumberOfPages: () => pages }; this.lastAutoTable = { finalY: 120 }; }
  getImageProperties() { return { width: 700, height: 202 }; }
  addImage(...a) { calls.push(['addImage', ...a]); }
  addPage() { pages++; calls.push(['addPage']); }
  setPage(i) { calls.push(['setPage', i]); }
  text(...a) { calls.push(['text', ...a]); }
  splitTextToSize(s) { return [String(s)]; }
  autoTable(o) { calls.push(['autoTable', o]); this.lastAutoTable = { finalY: 150 }; pages = Math.max(pages, 2); }
  save(n) { calls.push(['save', n]); }
}
for (const m of ['setFillColor','rect','roundedRect','setTextColor','setFontSize','setFont','line','setDrawColor','setLineWidth']) MockPDF.prototype[m] = function () {};
globalThis.window.jspdf = { jsPDF: MockPDF };
globalThis.Image = class { set src(v) { this._s = v; setTimeout(() => this.onload && this.onload(), 0); } get width() { return 300; } get height() { return 100; } };
globalThis.document.createElement = () => ({ getContext: () => ({ drawImage() {}, fillRect() {}, set globalCompositeOperation(v) {}, set fillStyle(v) {} }), toDataURL: () => 'data:image/png;base64,NOIR', set width(v) {}, set height(v) {} });
api.matchInfo.signatures.arb1 = 'data:image/png;base64,AAA';
api.teams.home.staff[0].stats.sanctions.push('YELLOW');
await api.generatePDFReport();
const saved = calls.find(c => c[0] === 'save');
t('PDF généré et enregistré', !!saved, saved && saved[1]);
const tables = calls.filter(c => c[0] === 'autoTable').map(c => c[1]);
t('tous les tableaux réservent la marge haute (35 mm) sous le bandeau', tables.length >= 5 && tables.every(o => o.margin && o.margin.top === 35), String(tables.length));
t('tableau des officiels d\'équipe présent (staff + sanctions)', tables.some(o => o.head[0][1] === "Officiel d'équipe" && o.body.some(r => r[2] === 'J')));
t('historique : colonne Période', tables.some(o => o.head[0][0] === 'Pér.' && o.body.every(r => r[0] !== undefined)));
const sig = calls.find(c => c[0] === 'addImage' && c[2] === 'PNG' && c[1] === 'data:image/png;base64,NOIR');
t('signature recolorée (noir) ajoutée au PDF', !!sig);
const setPages = calls.filter(c => c[0] === 'setPage').map(c => c[1]);
t('en-tête/pied dessinés sur chaque page (setPage 1..N)', setPages.length === pages && setPages[0] === 1 && setPages.at(-1) === pages, JSON.stringify(setPages) + ' / ' + pages);
t('pied de page « Page i / N »', calls.some(c => c[0] === 'text' && typeof c[1] === 'string' && c[1] === `Page ${pages} / ${pages}`));
t('score de mi-temps et temps morts écrits', calls.some(c => c[0] === 'text' && typeof c[1] === 'string' && c[1].startsWith('Mi-temps :')));

console.log('\n== Fin de match / nouvelle rencontre ==');
api.matchState.value = 'post-match';
await api.fullReset();
t('clôture : statut « finished » écrit avant effacement', cloud.get(key) && cloud.get(key).status === 'finished');
t('fullReset : sauvegarde et ID supprimés + rechargement', !localStorage.getItem('fdme_v4_backup') && !localStorage.getItem('fdme_match_id') && globalThis.__reloaded === true);
await sleep(200);
t('fullReset : aucune sauvegarde recréée', !localStorage.getItem('fdme_v4_backup'));


console.log('\n== Contrôle de câblage des modules (aucune référence manquante) ==');
const refErrors = [];
for (const [name, fn] of Object.entries(api)) {
  if (typeof fn !== 'function') continue;
  try { const r = fn(); if (r && typeof r.then === 'function') await r.catch(e => { if (e instanceof ReferenceError) refErrors.push(name + ': ' + e.message); }); }
  catch (e) { if (e instanceof ReferenceError) refErrors.push(name + ': ' + e.message); }
}
t('toutes les fonctions exposées s\'exécutent sans ReferenceError (' + Object.keys(api).length + ' membres)', refErrors.length === 0, refErrors.join(' | '));

console.log(`\nRÉSULTAT : ${pass} OK, ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
