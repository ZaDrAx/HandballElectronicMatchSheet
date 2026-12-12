// Environnement de test partagé : simule navigateur, Vue et Firebase (aucun réseau). Importer ce fichier EN PREMIER.
import { setTimeout as sleep } from 'node:timers/promises';
export { sleep };
export const store = new Map();
export const cloud = new Map();
const noop = () => {};
// Les minuteries de l'application (chrono, ping réseau) ne doivent pas empêcher Node de se terminer
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => { const t = realSetInterval(...a); if (t && t.unref) t.unref(); return t; };
const mounted = [];
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = globalThis;
globalThis.document = { getElementById: () => null, addEventListener: noop, querySelector: () => null, hidden: false, createElement: () => ({ getContext: () => ({}) }) };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.addEventListener = noop;
globalThis.location = { reload: () => { globalThis.__reloaded = true; }, protocol: 'http:' };
globalThis.fetch = async () => ({});
globalThis.alert = noop; globalThis.confirm = () => true; globalThis.prompt = () => null;
globalThis.Image = class {};
globalThis.__shim = {
  createApp: (def) => ({ mount: () => { globalThis.__api = def.setup(); } }),
  ref: (v) => ({ value: v }), reactive: (o) => o, computed: (fn) => ({ get value() { return fn(); } }),
  onMounted: (cb) => mounted.push(cb), onUnmounted: noop, watch: noop, nextTick: (f) => Promise.resolve().then(f),
  initializeApp: () => ({}), getFirestore: () => ({ fake: true }), initializeFirestore: () => ({ fake: true }),
  persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
  doc: (db, col, id) => ({ col, id }), setDoc: async (ref, data) => { cloud.set(ref.col + '/' + ref.id, JSON.parse(JSON.stringify(data))); },
  getDoc: async (ref) => ({ exists: () => cloud.has(ref.col + '/' + ref.id) }),
  collection: () => ({}), addDoc: async () => ({}), getDocs: async () => ({ forEach: noop, docs: [] })
};
/** Démarre l'application complète (main.js) et retourne l'API exposée au gabarit + le contexte partagé des modules. */
export async function boot() {
  await import('../js/main.js');
  mounted.splice(0).forEach(cb => cb());
  const api = globalThis.__api;
  return { api, ctx: api.appCtx };
}
const mk = (id, number, lastname, isGoalie = false) => ({ id, number: String(number), lastname, firstname: 'X', isGoalie, isPresent: true });
/** Application avec un match démarré : 2 équipes de 6 joueurs (gardien #1 de chaque côté), règles 1 min / 1 min d'exclusion. */
export async function startedMatch() {
  const { api, ctx } = await boot();
  api.config.homePlayers = [mk(1, 1, 'GARDIEN-H', true), mk(2, 2, 'DEUX'), mk(3, 10, 'DIX'), mk(4, 12, 'DOUZE'), mk(5, 7, 'SEPT'), mk(6, 9, 'NEUF')];
  api.config.guestPlayers = [mk(11, 1, 'GARDIEN-V', true), mk(12, 3, 'TROIS'), mk(13, 10, 'DIXV'), mk(14, 12, 'DOUZEV'), mk(15, 5, 'CINQ'), mk(16, 6, 'SIX')];
  api.config.homeStaff = [{ id: 100, role: 'A', firstname: 'a', lastname: 'COACH-H', isPresent: true }];
  api.config.guestStaff = [{ id: 200, role: 'A', firstname: 'b', lastname: 'COACH-V', isPresent: true }];
  Object.assign(api.matchInfo, { time: '20:30', location: 'Gym', category: 'U15', competition: 'Ligue' });
  Object.assign(api.matchInfo.options, { halfDuration: 1, periods: 2, breakDuration: 1, suspensionDuration: 1 });
  Object.assign(api.matchInfo.officials, { arb1: 'Arb 1', sec: 'Sec', chrono: 'Chr' });
  api.matchData.homeName = 'DOMICILE'; api.matchData.guestName = 'VISITEUR';
  await api.startMatch();
  const byNum = (key, n) => api.teams[key].players.find(p => p.number === String(n));
  return { api, ctx, byNum };
}
