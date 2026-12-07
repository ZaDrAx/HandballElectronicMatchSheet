// Chrono, périodes, exclusions, pause, temps morts
import { computed } from './vendor.js';
import { pushLog, undoLastAction } from './use-match-actions.js';
import { saveToDB } from './use-sync.js';

export function createTimerState(appCtx) {
    const { breakSeconds, matchInfo, timer } = appCtx;
            const formattedTimeUp = computed(() => { const m=Math.floor(timer.seconds/60).toString().padStart(2,'0'); const s=(timer.seconds%60).toString().padStart(2,'0'); return `${m}:${s}`; });

            const isExtraPeriod = computed(() => timer.period > (matchInfo.options.periods || 2));

            const periodLimitSec = computed(() => ((isExtraPeriod.value ? matchInfo.options.extraDuration : matchInfo.options.halfDuration) || 0) * 60);

            const formattedTimeDown = computed(() => { 
                const total = periodLimitSec.value;
                const rem = Math.max(0, total - timer.seconds);
                const m=Math.floor(rem/60).toString().padStart(2,'0'); const s=(rem%60).toString().padStart(2,'0'); return `${m}:${s}`; 
            });

            const periodName = computed(() => {
                const n = matchInfo.options.periods || 2;
                if (timer.period > n) return `PROLONGATION ${timer.period - n}`;
                if (n === 2) return timer.period === 1 ? '1re MI-TEMPS' : '2e MI-TEMPS';
                return `PÉRIODE ${timer.period}/${n}`;
            });

            const formattedBreakTime = computed(() => {
                const m = Math.floor(breakSeconds.value / 60).toString().padStart(2, '0');
                const s = (breakSeconds.value % 60).toString().padStart(2, '0');
                return `${m}:${s}`;
            });

    return { formattedTimeUp, isExtraPeriod, periodLimitSec, formattedTimeDown, periodName, formattedBreakTime };
}

// FUNCTIONS
export function toggleTimer(appCtx) {
    const { isEditMode, rt, timer } = appCtx;
                timer.running = !timer.running;
                if (timer.running) { isEditMode.value = false; rt.lastTickMs = Date.now(); }
                saveToDB(appCtx, true);
            
}

// Exclusions : secondes RESTANTES, décomptées uniquement quand le chrono tourne
// (elles survivent donc à la mi-temps, contrairement à l'ancienne heure absolue)
export function tickSuspensions(appCtx, d) {
    const { teams } = appCtx;
        return ['home', 'guest'].forEach(k => [...teams[k].players, ...teams[k].staff].forEach(p => {
                if (p.suspensionRemaining > 0) p.suspensionRemaining = Math.max(0, p.suspensionRemaining - d);
            }));
}

export function getRemainingSuspension(appCtx, p) {
        return Math.max(0, p.suspensionRemaining || 0);
}

export function formatSuspensionTime(appCtx, rem) {
                rem = Math.max(0, Math.ceil(rem || 0));
                return `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`;
            
}

// TIMER MODAL LOGIC
export function openTimerModal(appCtx) {
    const { isTimerModalOpen, periodLimitSec, timer, timerModal } = appCtx;
                const totalSec = periodLimitSec.value;
                const elapsedSec = timer.seconds;
                const remainingSec = Math.max(0, totalSec - elapsedSec);
                
                timerModal.elapsed.min = Math.floor(elapsedSec / 60);
                timerModal.elapsed.sec = elapsedSec % 60;
                timerModal.remaining.min = Math.floor(remainingSec / 60);
                timerModal.remaining.sec = remainingSec % 60;
                isTimerModalOpen.value = true;
            
}

export function updateTimerFromElapsed(appCtx) {
    const { periodLimitSec, timerModal } = appCtx;
                const elapsedTotal = (parseInt(timerModal.elapsed.min)||0)*60 + (parseInt(timerModal.elapsed.sec)||0);
                const totalSec = periodLimitSec.value;
                const rem = Math.max(0, totalSec - elapsedTotal);
                timerModal.remaining.min = Math.floor(rem/60);
                timerModal.remaining.sec = rem%60;
            
}

export function updateTimerFromRemaining(appCtx) {
    const { periodLimitSec, timerModal } = appCtx;
                const remTotal = (parseInt(timerModal.remaining.min)||0)*60 + (parseInt(timerModal.remaining.sec)||0);
                const totalSec = periodLimitSec.value;
                const elap = Math.max(0, totalSec - remTotal);
                timerModal.elapsed.min = Math.floor(elap/60);
                timerModal.elapsed.sec = elap%60;
            
}

export function saveTimer(appCtx) {
    const { isEditMode, isTimerModalOpen, timer, timerModal } = appCtx;
                timer.seconds = (parseInt(timerModal.elapsed.min)||0)*60 + (parseInt(timerModal.elapsed.sec)||0);
                isTimerModalOpen.value = false;
                isEditMode.value = false;
            
}

// Remise à zéro du compteur « temps morts de la mi-temps » (en 4 périodes : au début des périodes 1 et 3)
export function resetHalfTimeouts(appCtx, newPeriod) {
    const { matchInfo, teams } = appCtx;
                const n = matchInfo.options.periods || 2;
                const startsHalf = n === 4 ? (newPeriod === 1 || newPeriod === 3) : true;
                if (startsHalf) { teams.home.timeoutsInHalf = 0; teams.guest.timeoutsInHalf = 0; }
            
}

// Bouton du mode édition (correction manuelle de la période)
export function cyclePeriod(appCtx) {
    const { matchInfo, timer } = appCtx;
                const max = (matchInfo.options.periods || 2) + 2;
                timer.period = (timer.period >= max) ? 1 : timer.period + 1;
                resetHalfTimeouts(appCtx, timer.period);
            
}

export function adjustTimeout(appCtx, teamKey, delta) {
    const { teams } = appCtx;
                const newVal = teams[teamKey].timeouts + delta;
                if(newVal >= 0 && newVal <= 3) {
                    teams[teamKey].timeouts = newVal;
                    if(delta > 0) teams[teamKey].timeoutsInHalf++;
                    else teams[teamKey].timeoutsInHalf = Math.max(0, teams[teamKey].timeoutsInHalf - 1);
                }
            
}

export function canTakeTimeout(appCtx, k) {
    const { isExtraPeriod, teams } = appCtx;
                if (isExtraPeriod.value) return false; // pas de temps mort en prolongation
                return teams[k].timeouts < 3 && teams[k].timeoutsInHalf < 2;
            
}

export function triggerTimeout(appCtx, team) {
    const { currentTimeoutTeam, isTimeoutModalOpen, mkFx, rt, timeoutCount, timer } = appCtx;
                if (!canTakeTimeout(appCtx, team)) return;
                timer.running = false;
                const fx = mkFx();
                fx.timeout(team);
                pushLog(appCtx, { team, action: 'TEMPS MORT', actorNumber: '', actorName: '', details: '' }, fx.list);
                currentTimeoutTeam.value = team;
                timeoutCount.value = 60;
                isTimeoutModalOpen.value = true;
                if(rt.timeoutIntervalId) clearInterval(rt.timeoutIntervalId);
                rt.timeoutIntervalId = setInterval(() => { if(timeoutCount.value > 0) timeoutCount.value--; else clearInterval(rt.timeoutIntervalId); }, 1000);
            
}

export function cancelTimeout(appCtx) {
    const { currentTimeoutTeam, logs } = appCtx;
                const last = logs.value[logs.value.length - 1];
                if (currentTimeoutTeam.value && last && last.action === 'TEMPS MORT') undoLastAction(appCtx);
                closeTimeoutModal(appCtx);
            
}

export function closeTimeoutModal(appCtx) {
    const { isTimeoutModalOpen, rt } = appCtx;
                isTimeoutModalOpen.value = false;
                if(rt.timeoutIntervalId) clearInterval(rt.timeoutIntervalId);
            
}

// --- FIN DE PÉRIODE & PAUSE ---
export function startBreak(appCtx) {
    const { breakSeconds, isInBreak, isPeriodEnded, matchInfo, rt } = appCtx;
                isInBreak.value = true;
                isPeriodEnded.value = false;
                breakSeconds.value = matchInfo.options.breakDuration * 60;
                rt.breakEndMs = Date.now() + breakSeconds.value * 1000;
            
}

export function startNextPeriod(appCtx) {
    const { isInBreak, rt, timer } = appCtx;
                isInBreak.value = false;
                rt.breakEndMs = 0;
                timer.seconds = 0;
                timer.period++;
                resetHalfTimeouts(appCtx, timer.period);
            
}

export function closePeriodOverlay(appCtx) {
    const { isPeriodEnded } = appCtx;
                isPeriodEnded.value = false;
                // Keep timer paused at the limit
            
}

// Horloge basée sur l'heure réelle : rattrape le temps perdu si l'onglet ou la tablette a été figé
export function tick(appCtx) {
    const { breakSeconds, isInBreak, isPeriodEnded, periodLimitSec, rt, timer } = appCtx;
                const now = Date.now();
                if (timer.running) {
                    let d = Math.floor((now - rt.lastTickMs) / 1000);
                    if (d >= 1) {
                        rt.lastTickMs += d * 1000;
                        const limit = periodLimitSec.value;
                        if (limit > 0) d = Math.min(d, Math.max(0, limit - timer.seconds));
                        if (d > 0) { timer.seconds += d; tickSuspensions(appCtx, d); }
                        if (limit > 0 && timer.seconds >= limit) {
                            timer.seconds = limit;
                            timer.running = false;
                            if (!isPeriodEnded.value) isPeriodEnded.value = true;
                        }
                    }
                }
                if (isInBreak.value && rt.breakEndMs) breakSeconds.value = Math.max(0, Math.ceil((rt.breakEndMs - now) / 1000));
            
}
