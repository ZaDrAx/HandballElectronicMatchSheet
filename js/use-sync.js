// Réseau, sauvegarde locale et Firestore, restauration, écran allumé
import { ref, watch, initializeApp, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc } from './vendor.js';
import { withTimeout } from './utils.js';
import { firebaseConfig } from './config/firebase-config.js';

export function useSync(ctx) {
            const { breakSeconds, config, dbStatusClass, dbStatusText, hasSavedData, isInBreak, isPeriodEnded, logs, matchData, matchInfo, matchState, rt, showNotification, syncCategorySelect, syncCompetitionSelect, teams, timer } = ctx;
            const setOnlineStatus = (isOnline) => {
                if (isOnline) {
                    if (rt.syncError) return; // une erreur d'écriture reste affichée tant qu'une écriture n'a pas réussi
                    if (dbStatusText.value !== 'ONLINE') {
                        dbStatusText.value = 'ONLINE';
                        dbStatusClass.value = 'bg-success';
                        if (matchState.value === 'live') showNotification("Connexion rétablie 🟢", 'success');
                    }
                } else {
                    if (dbStatusText.value !== '⚠️ HORS LIGNE') {
                        dbStatusText.value = '⚠️ HORS LIGNE';
                        dbStatusClass.value = 'bg-danger blink-danger';
                        showNotification("⚠️ COUPURE RÉSEAU DÉTECTÉE !");
                    }
                }
            };


            // Ping léger vers l'infrastructure Google/Firestore (et non plus google.com)
            const checkInternetConnection = async () => {
                if (!navigator.onLine) { setOnlineStatus(false); return; }
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 3000);
                try {
                    await fetch('https://firestore.googleapis.com/?' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
                    clearTimeout(timeoutId);
                    setOnlineStatus(true);
                } catch (error) {
                    clearTimeout(timeoutId);
                    setOnlineStatus(false);
                }
            };


            window.addEventListener('online', () => checkInternetConnection());

            window.addEventListener('offline', () => setOnlineStatus(false));


            try {
                const app = initializeApp(firebaseConfig);
                try {
                    // Cache local : les écritures faites hors ligne sont conservées et envoyées au retour du réseau
                    rt.db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
                } catch (e) {
                    console.warn('Cache hors ligne Firestore indisponible', e);
                    rt.db = getFirestore(app);
                }
                checkInternetConnection();
                setInterval(checkInternetConnection, 5000);
            } catch (e) {
                console.log("Mode Hors Ligne forcé");
                setOnlineStatus(false);
            }


            // --- RESTAURATION (chrono, période, temps morts, exclusions, signatures...) ---
            const refreshRestoreInfo = () => {
                try {
                    const raw = localStorage.getItem('fdme_v4_backup');
                    if (!raw) { hasSavedData.value = false; rt.protectBackup = false; return; }
                    const s = JSON.parse(raw);
                    hasSavedData.value = true;
                    rt.protectBackup = (s.matchState === 'live' || s.matchState === 'post-match');
                    restoreLabel.value = s.matchState === 'live' ? 'Reprendre le match en cours'
                        : s.matchState === 'post-match' ? 'Rouvrir le dernier match terminé' : 'Restaurer la configuration';
                } catch (e) { hasSavedData.value = false; rt.protectBackup = false; }
            };


            const loadBackup = () => {
                try {
                    const s = JSON.parse(localStorage.getItem('fdme_v4_backup'));
                    if (!s) return;
                    Object.assign(matchData, s.matchData);
                    Object.assign(config, s.config);
                    if (s.matchInfo) {
                        const mi = s.matchInfo;
                        Object.assign(matchInfo, {
                            ...mi,
                            officials: { ...matchInfo.officials, ...(mi.officials || {}) },
                            options: { ...matchInfo.options, ...(mi.options || {}) },
                            signatures: { ...matchInfo.signatures, ...(mi.signatures || {}) },
                            reports: { general: (mi.reports && mi.reports.general) || '', disciplinary: (mi.reports && mi.reports.disciplinary) || {} }
                        });
                    }
                    if (s.teams && (s.matchState === 'live' || s.matchState === 'post-match')) {
                        Object.assign(teams, s.teams);
                        ['home', 'guest'].forEach(k => [...teams[k].players, ...teams[k].staff].forEach(p => {
                            if (p.suspensionRemaining === undefined) p.suspensionRemaining = p.suspensionEnd ? Math.max(0, p.suspensionEnd - ((s.timer && s.timer.seconds) || 0)) : 0;
                            delete p.suspensionEnd;
                            if (p.stats && p.stats.sanctions) p.stats.sanctions = p.stats.sanctions.filter(x => x !== 'But_Encaisse');
                        }));
                    }
                    logs.value = s.logs || [];
                    if (s.timer) { timer.seconds = s.timer.seconds || 0; timer.period = s.timer.period || 1; }
                    timer.running = false;
                    const f = s.flags || {};
                    isPeriodEnded.value = !!f.isPeriodEnded;
                    isInBreak.value = !!f.isInBreak;
                    rt.breakEndMs = f.breakEndMs || 0;
                    if (isInBreak.value && rt.breakEndMs) breakSeconds.value = Math.max(0, Math.ceil((rt.breakEndMs - Date.now()) / 1000));
                    matchState.value = s.matchState || 'config';
                    if (s.matchInfo && s.matchInfo.matchId) { rt.matchDocId = s.matchInfo.matchId; localStorage.setItem('fdme_match_id', rt.matchDocId); }
                    rt.protectBackup = false;
                    syncCategorySelect(); syncCompetitionSelect();
                    showNotification("Match restauré. Le chrono est en pause.", 'success');
                } catch (e) { console.error(e); showNotification("❌ Restauration impossible"); }
            };


            const restoreLabel = ref('Restaurer');


            const requestWakeLock = async () => {
                try {
                    if ('wakeLock' in navigator && !rt.wakeLock) {
                        rt.wakeLock = await navigator.wakeLock.request('screen');
                        rt.wakeLock.addEventListener('release', () => { rt.wakeLock = null; });
                    }
                } catch (e) { /* non supporté */ }
            };


            // --- SAUVEGARDE (locale à chaque changement, cloud pendant le match ET après) ---
            const buildSnapshot = () => ({
                matchData, config, teams, logs: logs.value,
                timer: { seconds: timer.seconds, period: timer.period, running: timer.running, lastTick: Date.now() },
                flags: { isPeriodEnded: isPeriodEnded.value, isInBreak: isInBreak.value, breakEndMs: rt.breakEndMs },
                matchState: matchState.value,
                matchInfo,
                status: matchState.value === 'post-match' ? 'signing' : 'live', // 'finished' verrouille le document (règles Firestore) : écrit seulement à la clôture
                lastUpdate: new Date().toISOString()
            });


            const saveToDB = async (force = false) => {
                if (rt.resetting) return;
                // Tant que l'utilisateur n'a pas décidé de restaurer, on ne remplace pas une sauvegarde de match par un écran vierge
                if (matchState.value === 'config' && rt.protectBackup) return;

                const snap = JSON.parse(JSON.stringify(buildSnapshot()));
                try { localStorage.setItem('fdme_v4_backup', JSON.stringify(snap)); }
                catch (e) { console.warn('Sauvegarde locale impossible', e); }

                if (!rt.db || (matchState.value !== 'live' && matchState.value !== 'post-match')) return;
                if (rt.cloudInFlight) { rt.cloudDirty = true; return; }
                rt.cloudInFlight = true;
                try {
                    // Écrasement complet (plus de fusion qui laissait des restes d'un autre match)
                    await withTimeout(setDoc(doc(rt.db, "matches", matchInfo.matchId || rt.matchDocId), snap), 10000);
                    rt.syncError = false;
                    if (navigator.onLine && dbStatusText.value !== 'ONLINE') { dbStatusText.value = 'ONLINE'; dbStatusClass.value = 'bg-success'; }
                } catch (err) {
                    rt.syncError = true;
                    if (err && err.message === 'timeout') {
                        dbStatusText.value = 'SYNC EN ATTENTE';
                    } else {
                        console.error("Erreur sync:", err);
                        dbStatusText.value = 'SYNC ERREUR' + (err && err.code ? ' · ' + err.code : '');
                    }
                    dbStatusClass.value = 'bg-warning text-dark';
                } finally {
                    rt.cloudInFlight = false;
                    if (rt.cloudDirty) { rt.cloudDirty = false; scheduleSave(); }
                }
            };


            const scheduleSave = () => {
                if (rt.saveDebounce) return;
                rt.saveDebounce = setTimeout(() => { rt.saveDebounce = null; saveToDB(true); }, 1500);
            };

            watch([matchData, config, teams, logs, matchInfo], scheduleSave, { deep: true });

            watch(() => [timer.period, timer.running, matchState.value, isPeriodEnded.value, isInBreak.value], scheduleSave);

            watch(() => timer.seconds, (v) => { if (v % 5 === 0) scheduleSave(); });

            return { setOnlineStatus, checkInternetConnection, refreshRestoreInfo, loadBackup, restoreLabel, requestWakeLock, buildSnapshot, saveToDB, scheduleSave };
}
