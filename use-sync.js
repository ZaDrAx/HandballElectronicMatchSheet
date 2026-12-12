// Réseau, sauvegarde locale et Firestore, restauration, écran allumé
import { ref, watch, initializeApp, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc } from './vendor.js';
import { withTimeout } from './utils.js';
import { firebaseConfig } from './config/firebase-config.js';

export function createSyncState(appCtx) {
    const { config, isInBreak, isPeriodEnded, logs, matchData, matchInfo, matchState, rt, teams, timer } = appCtx;
            window.addEventListener('online', () => checkInternetConnection(appCtx));

            window.addEventListener('offline', () => setOnlineStatus(appCtx, false));


            try {
                const app = initializeApp(firebaseConfig);
                try {
                    // Cache local : les écritures faites hors ligne sont conservées et envoyées au retour du réseau
                    rt.db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
                } catch (e) {
                    console.warn('Cache hors ligne Firestore indisponible', e);
                    rt.db = getFirestore(app);
                }
                checkInternetConnection(appCtx);
                setInterval(((...a) => checkInternetConnection(appCtx, ...a)), 5000);
            } catch (e) {
                console.log("Mode Hors Ligne forcé");
                setOnlineStatus(appCtx, false);
            }


            const restoreLabel = ref('Restaurer');


            watch([matchData, config, teams, logs, matchInfo], ((...a) => scheduleSave(appCtx, ...a)), { deep: true });

            watch(() => [timer.period, timer.running, matchState.value, isPeriodEnded.value, isInBreak.value], ((...a) => scheduleSave(appCtx, ...a)));

            watch(() => timer.seconds, (v) => { if (v % 5 === 0) scheduleSave(appCtx); });

    return { restoreLabel };
}

export function setOnlineStatus(appCtx, isOnline) {
    const { dbStatusClass, dbStatusText, matchState, rt, showNotification } = appCtx;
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
            
}

// Ping léger vers l'infrastructure Google/Firestore (et non plus google.com)
export async function checkInternetConnection(appCtx) {
                if (!navigator.onLine) { setOnlineStatus(appCtx, false); return; }
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 3000);
                try {
                    await fetch('https://firestore.googleapis.com/?' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
                    clearTimeout(timeoutId);
                    setOnlineStatus(appCtx, true);
                } catch (error) {
                    clearTimeout(timeoutId);
                    setOnlineStatus(appCtx, false);
                }
            
}

// --- RESTAURATION (chrono, période, temps morts, exclusions, signatures...) ---
export function refreshRestoreInfo(appCtx) {
    const { hasSavedData, restoreLabel, rt } = appCtx;
                try {
                    const raw = localStorage.getItem('fdme_v4_backup');
                    if (!raw) { hasSavedData.value = false; rt.protectBackup = false; return; }
                    const s = JSON.parse(raw);
                    hasSavedData.value = true;
                    rt.protectBackup = (s.matchState === 'live' || s.matchState === 'post-match');
                    restoreLabel.value = s.matchState === 'live' ? 'Reprendre le match en cours'
                        : s.matchState === 'post-match' ? 'Rouvrir le dernier match terminé' : 'Restaurer la configuration';
                } catch (e) { hasSavedData.value = false; rt.protectBackup = false; }
            
}

export function loadBackup(appCtx) {
    const { breakSeconds, config, isInBreak, isPeriodEnded, logs, matchData, matchInfo, matchState, rt, showNotification, syncCategorySelect, syncCompetitionSelect, teams, timer } = appCtx;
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
            
}

export async function requestWakeLock(appCtx) {
    const { rt } = appCtx;
                try {
                    if ('wakeLock' in navigator && !rt.wakeLock) {
                        rt.wakeLock = await navigator.wakeLock.request('screen');
                        rt.wakeLock.addEventListener('release', () => { rt.wakeLock = null; });
                    }
                } catch (e) { /* non supporté */ }
            
}

// --- SAUVEGARDE (locale à chaque changement, cloud pendant le match ET après) ---
export function buildSnapshot(appCtx) {
    const { config, isInBreak, isPeriodEnded, logs, matchData, matchInfo, matchState, rt, teams, timer } = appCtx;
        return ({
                matchData, config, teams, logs: logs.value,
                timer: { seconds: timer.seconds, period: timer.period, running: timer.running, lastTick: Date.now() },
                flags: { isPeriodEnded: isPeriodEnded.value, isInBreak: isInBreak.value, breakEndMs: rt.breakEndMs },
                matchState: matchState.value,
                matchInfo,
                status: matchState.value === 'post-match' ? 'signing' : 'live', // 'finished' verrouille le document (règles Firestore) : écrit seulement à la clôture
                lastUpdate: new Date().toISOString()
            });
}

export async function saveToDB(appCtx, force = false) {
    const { config, dbStatusClass, dbStatusText, matchInfo, matchState, rt } = appCtx;
                if (rt.resetting) return;
                // Tant que l'utilisateur n'a pas décidé de restaurer, on ne remplace pas une sauvegarde de match par un écran vierge
                if (matchState.value === 'config' && rt.protectBackup) return;

                const snap = JSON.parse(JSON.stringify(buildSnapshot(appCtx)));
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
                    if (rt.cloudDirty) { rt.cloudDirty = false; scheduleSave(appCtx); }
                }
            
}

export function scheduleSave(appCtx) {
    const { rt } = appCtx;
                if (rt.saveDebounce) return;
                rt.saveDebounce = setTimeout(() => { rt.saveDebounce = null; saveToDB(appCtx, true); }, 1500);
            
}
