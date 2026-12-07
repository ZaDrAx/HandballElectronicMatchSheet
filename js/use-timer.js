// Chrono, périodes, exclusions, pause, temps morts
import { computed } from './vendor.js';

export function useTimer(ctx) {
            const { breakSeconds, currentTimeoutTeam, isEditMode, isInBreak, isPeriodEnded, isTimeoutModalOpen, isTimerModalOpen, logs, matchInfo, rt, teams, timeoutCount, timer, timerModal } = ctx;
            const mkFx = (...a) => ctx.mkFx(...a); // fourni par un module créé plus tard
            const pushLog = (...a) => ctx.pushLog(...a); // fourni par un module créé plus tard
            const saveToDB = (...a) => ctx.saveToDB(...a); // fourni par un module créé plus tard
            const undoLastAction = (...a) => ctx.undoLastAction(...a); // fourni par un module créé plus tard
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


            // FUNCTIONS
            const toggleTimer = () => {
                timer.running = !timer.running;
                if (timer.running) { isEditMode.value = false; rt.lastTickMs = Date.now(); }
                saveToDB(true);
            };


            // Exclusions : secondes RESTANTES, décomptées uniquement quand le chrono tourne
            // (elles survivent donc à la mi-temps, contrairement à l'ancienne heure absolue)
            const tickSuspensions = (d) => ['home', 'guest'].forEach(k => [...teams[k].players, ...teams[k].staff].forEach(p => {
                if (p.suspensionRemaining > 0) p.suspensionRemaining = Math.max(0, p.suspensionRemaining - d);
            }));

            const getRemainingSuspension = (p) => Math.max(0, p.suspensionRemaining || 0);

            const formatSuspensionTime = (rem) => {
                rem = Math.max(0, Math.ceil(rem || 0));
                return `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`;
            };


            // TIMER MODAL LOGIC
            const openTimerModal = () => {
                const totalSec = periodLimitSec.value;
                const elapsedSec = timer.seconds;
                const remainingSec = Math.max(0, totalSec - elapsedSec);
                
                timerModal.elapsed.min = Math.floor(elapsedSec / 60);
                timerModal.elapsed.sec = elapsedSec % 60;
                timerModal.remaining.min = Math.floor(remainingSec / 60);
                timerModal.remaining.sec = remainingSec % 60;
                isTimerModalOpen.value = true;
            };
            

            const updateTimerFromElapsed = () => {
                const elapsedTotal = (parseInt(timerModal.elapsed.min)||0)*60 + (parseInt(timerModal.elapsed.sec)||0);
                const totalSec = periodLimitSec.value;
                const rem = Math.max(0, totalSec - elapsedTotal);
                timerModal.remaining.min = Math.floor(rem/60);
                timerModal.remaining.sec = rem%60;
            };
            

            const updateTimerFromRemaining = () => {
                const remTotal = (parseInt(timerModal.remaining.min)||0)*60 + (parseInt(timerModal.remaining.sec)||0);
                const totalSec = periodLimitSec.value;
                const elap = Math.max(0, totalSec - remTotal);
                timerModal.elapsed.min = Math.floor(elap/60);
                timerModal.elapsed.sec = elap%60;
            };
            

            const saveTimer = () => {
                timer.seconds = (parseInt(timerModal.elapsed.min)||0)*60 + (parseInt(timerModal.elapsed.sec)||0);
                isTimerModalOpen.value = false;
                isEditMode.value = false;
            };


            // Remise à zéro du compteur « temps morts de la mi-temps » (en 4 périodes : au début des périodes 1 et 3)
            const resetHalfTimeouts = (newPeriod) => {
                const n = matchInfo.options.periods || 2;
                const startsHalf = n === 4 ? (newPeriod === 1 || newPeriod === 3) : true;
                if (startsHalf) { teams.home.timeoutsInHalf = 0; teams.guest.timeoutsInHalf = 0; }
            };

            // Bouton du mode édition (correction manuelle de la période)
            const cyclePeriod = () => {
                const max = (matchInfo.options.periods || 2) + 2;
                timer.period = (timer.period >= max) ? 1 : timer.period + 1;
                resetHalfTimeouts(timer.period);
            };


            const adjustTimeout = (teamKey, delta) => {
                const newVal = teams[teamKey].timeouts + delta;
                if(newVal >= 0 && newVal <= 3) {
                    teams[teamKey].timeouts = newVal;
                    if(delta > 0) teams[teamKey].timeoutsInHalf++;
                    else teams[teamKey].timeoutsInHalf = Math.max(0, teams[teamKey].timeoutsInHalf - 1);
                }
            };


            const canTakeTimeout = (k) => {
                if (isExtraPeriod.value) return false; // pas de temps mort en prolongation
                return teams[k].timeouts < 3 && teams[k].timeoutsInHalf < 2;
            };


            const triggerTimeout = (team) => {
                if (!canTakeTimeout(team)) return;
                timer.running = false;
                const fx = mkFx();
                fx.timeout(team);
                pushLog({ team, action: 'TEMPS MORT', actorNumber: '', actorName: '', details: '' }, fx.list);
                currentTimeoutTeam.value = team;
                timeoutCount.value = 60;
                isTimeoutModalOpen.value = true;
                if(rt.timeoutIntervalId) clearInterval(rt.timeoutIntervalId);
                rt.timeoutIntervalId = setInterval(() => { if(timeoutCount.value > 0) timeoutCount.value--; else clearInterval(rt.timeoutIntervalId); }, 1000);
            };


            const cancelTimeout = () => {
                const last = logs.value[logs.value.length - 1];
                if (currentTimeoutTeam.value && last && last.action === 'TEMPS MORT') undoLastAction();
                closeTimeoutModal();
            };


            const closeTimeoutModal = () => {
                isTimeoutModalOpen.value = false;
                if(rt.timeoutIntervalId) clearInterval(rt.timeoutIntervalId);
            };


            // --- FIN DE PÉRIODE & PAUSE ---
            const startBreak = () => {
                isInBreak.value = true;
                isPeriodEnded.value = false;
                breakSeconds.value = matchInfo.options.breakDuration * 60;
                rt.breakEndMs = Date.now() + breakSeconds.value * 1000;
            };


            const startNextPeriod = () => {
                isInBreak.value = false;
                rt.breakEndMs = 0;
                timer.seconds = 0;
                timer.period++;
                resetHalfTimeouts(timer.period);
            };


            const closePeriodOverlay = () => {
                isPeriodEnded.value = false;
                // Keep timer paused at the limit
            };


            // Horloge basée sur l'heure réelle : rattrape le temps perdu si l'onglet ou la tablette a été figé
            const tick = () => {
                const now = Date.now();
                if (timer.running) {
                    let d = Math.floor((now - rt.lastTickMs) / 1000);
                    if (d >= 1) {
                        rt.lastTickMs += d * 1000;
                        const limit = periodLimitSec.value;
                        if (limit > 0) d = Math.min(d, Math.max(0, limit - timer.seconds));
                        if (d > 0) { timer.seconds += d; tickSuspensions(d); }
                        if (limit > 0 && timer.seconds >= limit) {
                            timer.seconds = limit;
                            timer.running = false;
                            if (!isPeriodEnded.value) isPeriodEnded.value = true;
                        }
                    }
                }
                if (isInBreak.value && rt.breakEndMs) breakSeconds.value = Math.max(0, Math.ceil((rt.breakEndMs - now) / 1000));
            };

            return { formattedTimeUp, isExtraPeriod, periodLimitSec, formattedTimeDown, periodName, formattedBreakTime, toggleTimer, tickSuspensions, getRemainingSuspension, formatSuspensionTime, openTimerModal, updateTimerFromElapsed, updateTimerFromRemaining, saveTimer, resetHalfTimeouts, cyclePeriod, adjustTimeout, canTakeTimeout, triggerTimeout, cancelTimeout, closeTimeoutModal, startBreak, startNextPeriod, closePeriodOverlay, tick };
}
