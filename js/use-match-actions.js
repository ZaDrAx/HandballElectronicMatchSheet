// Démarrage du match, actions (buts, sanctions…), annulation, fin de match
import { doc, setDoc, getDoc } from './vendor.js';
import { localDateStr, withTimeout } from './utils.js';
import { createActionEffects } from './effects.js';
import { buildSnapshot, saveToDB } from './use-sync.js';

export function createMatchActionsState(appCtx) {
    const { matchData, teams } = appCtx;
            // --- Effets réversibles : chaque action enregistre ce qu'elle modifie, ce qui permet un « Annuler » complet ---
            const { mkFx, findPerson, revertEffects } = createActionEffects({ matchData, teams });

            const confirmReset = ((...a) => fullReset(appCtx, ...a));

    return { mkFx, findPerson, revertEffects, confirmReset };
}

export function resolveRedCard(appCtx, with2Min) {
    const { matchInfo, redCardModal } = appCtx;
                const p = redCardModal.player;
                if (p && p.stats) {
                    p.stats.sanctions.push('RED');
                    if (with2Min) {
                        p.stats.sanctions.push('2min');
                        p.suspensionRemaining = matchInfo.options.suspensionDuration * 60;
                    }
                }
                redCardModal.isOpen = false;
                redCardModal.player = null;
                redCardModal.teamKey = null;
            
}

export function makeMatchId(appCtx) {
    const { matchInfo } = appCtx;
                const d = (matchInfo.date || localDateStr()).replace(/-/g, '');
                const t = (matchInfo.time || '').replace(':', '');
                return `${d}-${t || 'XXXX'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
            
}

export function addLatePlayer(appCtx, tKey) {
    const { showNotification, teams } = appCtx;
                const numRaw = prompt("Numéro du nouveau joueur ?");
                if (!numRaw || !numRaw.trim()) return;
                const num = numRaw.trim();
                if (teams[tKey].players.some(p => String(p.number) === num)) { showNotification(`Le numéro ${num} existe déjà dans cette équipe.`); return; }
                const lastname = (prompt("Nom du joueur (laisser vide si inconnu) :") || '').trim().toUpperCase() || 'NOUVEAU';
                const isGoalie = confirm("Ce joueur est-il gardien de but ?\n(OK = oui, Annuler = non)");
                teams[tKey].players.push({
                    id: Date.now() + Math.random(), number: num, lastname, firstname: '', isGoalie, isPresent: true,
                    stats: { goals: 0, shots: 0, saves: 0, conceded: 0, sanctions: [] }, suspensionRemaining: 0
                });
            
}

export async function startMatch(appCtx) {
    const { config, matchInfo, matchState, rt, showNotification, teams } = appCtx;
                const missingFields = [];

                // 1. Validations Infos Générales
                if (!matchInfo.date) missingFields.push("Date");
                if (!matchInfo.time) missingFields.push("Heure");
                if (!matchInfo.location) missingFields.push("Lieu");
                if (!matchInfo.category) missingFields.push("Catégorie");
                if (!matchInfo.competition) missingFields.push("Compétition");

                // --- NOUVEAU : Validation des Règles (puisqu'elles ne sont plus pré-remplies) ---
                if (!matchInfo.options.halfDuration) missingFields.push("Durée d'une mi-temps");
                if (!matchInfo.options.periods) missingFields.push("Nombre de périodes");
                if (matchInfo.options.breakDuration === null) missingFields.push("Durée de la pause");
                if (!matchInfo.options.suspensionDuration) missingFields.push("Durée exclusion (2min)");

                // --- Validations Officiels ---
                if (!matchInfo.officials.arb1) missingFields.push("Arbitre 1");
                if (!matchInfo.officials.sec) missingFields.push("Secrétaire");
                if (!matchInfo.officials.chrono) missingFields.push("Chronométreur");

                // --- VÉRIFICATION DES NUMÉROS MANQUANTS ---
                const hasMissingNum = (p) => p.isPresent && (p.number === null || String(p.number).trim() === '');
                const homeNoNum = config.homePlayers.filter(hasMissingNum);
                const guestNoNum = config.guestPlayers.filter(hasMissingNum);

                if (homeNoNum.length > 0) {
                    const names = homeNoNum.map(p => p.lastname || 'Inconnu').slice(0, 2).join(', ');
                    missingFields.push(`Domicile : ${homeNoNum.length} joueur(s) présent(s) SANS numéro (${names}...)`);
                }
                if (guestNoNum.length > 0) {
                    const names = guestNoNum.map(p => p.lastname || 'Inconnu').slice(0, 2).join(', ');
                    missingFields.push(`Visiteur : ${guestNoNum.length} joueur(s) présent(s) SANS numéro (${names}...)`);
                }

                // --- VÉRIFICATION DES DOUBLONS ---
                const findDuplicates = (list) => {
                    const activePlayers = list.filter(p => p.isPresent && p.number !== null && String(p.number).trim() !== '');
                    const numbers = activePlayers.map(p => String(p.number).trim());
                    return numbers.filter((item, index) => numbers.indexOf(item) !== index);
                };

                const homeDupes = [...new Set(findDuplicates(config.homePlayers))];
                const guestDupes = [...new Set(findDuplicates(config.guestPlayers))];

                if (homeDupes.length > 0) missingFields.push(`Domicile: Numéro(s) en double (${homeDupes.join(', ')})`);
                if (guestDupes.length > 0) missingFields.push(`Visiteurs: Numéro(s) en double (${guestDupes.join(', ')})`);

                // --- VÉRIFICATION DU NOMBRE MINIMUM (5) ---
                const isValid = (p) => p.isPresent && p.number !== null && String(p.number).trim() !== '';
                const homeCount = config.homePlayers.filter(isValid).length;
                const guestCount = config.guestPlayers.filter(isValid).length;

                if (homeNoNum.length === 0 && homeCount < 5) missingFields.push(`Domicile: Pas assez de joueurs valides (${homeCount}/5 min)`);
                if (guestNoNum.length === 0 && guestCount < 5) missingFields.push(`Visiteur: Pas assez de joueurs valides (${guestCount}/5 min)`);
                
                // --- VÉRIFICATION STAFF ---
                const homeStaffCount = config.homeStaff.filter(s => s.isPresent).length;
                const guestStaffCount = config.guestStaff.filter(s => s.isPresent).length;
                if (homeStaffCount > 4) missingFields.push("Domicile: Trop d'officiels (>4)");
                if (guestStaffCount > 4) missingFields.push("Visiteur: Trop d'officiels (>4)");

                // --- AFFICHAGE DES ERREURS ET ARRÊT ---
                if (missingFields.length > 0) { 
                    showNotification("⛔ CHAMPS MANQUANTS :\n" + missingFields.join(" | "), 'error'); 
                    return; 
                }

                if (!matchInfo.options.extraDuration) matchInfo.options.extraDuration = 5;
                matchInfo.matchId = (matchInfo.matchId || '').trim() || makeMatchId(appCtx);

                if (rt.protectBackup && !confirm("Une sauvegarde de match (en cours ou terminé) existe sur cet appareil.\nLa remplacer par ce nouveau match ?")) return;

                // Évite d'écraser sans le savoir un autre match portant le même identifiant
                if (rt.db && navigator.onLine) {
                    try {
                        const ex = await withTimeout(getDoc(doc(rt.db, 'matches', matchInfo.matchId)), 3000);
                        if (ex.exists() && localStorage.getItem('fdme_match_id') !== matchInfo.matchId) {
                            if (!confirm(`Un match « ${matchInfo.matchId} » existe déjà dans la base.\nL'écraser ?`)) return;
                        }
                    } catch (e) { /* hors ligne ou lecture refusée : on continue */ }
                }
                rt.matchDocId = matchInfo.matchId;
                localStorage.setItem('fdme_match_id', rt.matchDocId);
                rt.protectBackup = false;

                // --- INITIALISATION DU MATCH ---
                const initP = (p) => ({ ...p, stats: {goals:0, shots:0, saves:0, conceded:0, sanctions:[]}, suspensionRemaining: 0, isPresent: true });
                
                teams.home.players = config.homePlayers.filter(isValid).map(initP);
                teams.guest.players = config.guestPlayers.filter(isValid).map(initP);
                
                teams.home.staff = config.homeStaff.filter(s => s.isPresent && s.role).map(s=>({...s, stats:{sanctions:[]}, suspensionRemaining:0}));
                teams.guest.staff = config.guestStaff.filter(s => s.isPresent && s.role).map(s=>({...s, stats:{sanctions:[]}, suspensionRemaining:0}));
                
                matchState.value = 'live';
                
                setTimeout(() => saveToDB(appCtx, true), 100);
            
}

// RULES LOGIC HELPERS
export function getTeamYellows(appCtx, teamKey) {
    const { teams } = appCtx;
                 let count = 0;
                 teams[teamKey].players.forEach(p => { if(p.stats && p.stats.sanctions.includes('YELLOW')) count++; });
                 return count;
            
}

export function getStaffYellows(appCtx, teamKey) {
    const { teams } = appCtx;
                 let count = 0;
                 teams[teamKey].staff.forEach(s => { if(s.stats && s.stats.sanctions.includes('YELLOW')) count++; });
                 return count;
            
}

export function checkRules(appCtx, target, teamKey, type) {
                if(type === 'YELLOW') {
                    if(!target.stats) return null; // Safe check
                    if(target.stats.sanctions.includes('YELLOW')) return "Ce joueur a déjà un avertissement.";
                    if(target.stats.sanctions.includes('2min')) return "Joueur déjà exclu (2'), pas d'avertissement possible.";
                    if(!target.role && getTeamYellows(appCtx, teamKey) >= 3) return "L'équipe a déjà atteint 3 avertissements.";
                    if(target.role && getStaffYellows(appCtx, teamKey) >= 1) return "Le staff a déjà reçu un avertissement.";
                }
                return null;
            
}

// Chaque ligne du journal porte maintenant la période et des identifiants structurés (plus de recherche dans du texte)
export function pushLog(appCtx, entry, fxList) {
    const { formattedTimeUp, logs, matchData, timer } = appCtx;
                logs.value.push({
                    timeStr: formattedTimeUp.value, period: timer.period, score: `${matchData.homeScore}-${matchData.guestScore}`,
                    ...entry, fx: fxList || []
                });
            
}

export function sortNumeric(appCtx, a, b) {
        return (parseInt(a.number) || 999) - (parseInt(b.number) || 999);
}

export function openSecondary(appCtx, mode, title, list, nullText) {
    const { secondarySelection } = appCtx;
                secondarySelection.mode = mode; secondarySelection.title = title; secondarySelection.list = list;
                secondarySelection.nullOptionText = nullText; secondarySelection.isOpen = true;
            
}

export function processAction(appCtx, type) {
    const { cancelSelection, matchInfo, mkFx, opponentTeamPlayers, pendingAction, secondarySelection, showNotification } = appCtx;
                const { target, teamKey } = pendingAction;
                if (!target) return;
                const error = checkRules(appCtx, target, teamKey, type);
                if(error) { showNotification(error); cancelSelection(); return; }
                pendingAction.lastType = type;

                const all = [...opponentTeamPlayers.value];
                const goalies = all.filter(p => p.isGoalie).sort(((...a) => sortNumeric(appCtx, ...a)));
                const shooters = [...all].sort(((...a) => sortNumeric(appCtx, ...a)));

                const autoGoalie = (mode) => {
                    if (goalies.length > 1) return false;
                    secondarySelection.mode = mode;
                    assignSecondaryTarget(appCtx, goalies[0] || null);
                    return true;
                };
                if (type === '7M_MISS')  { if (!autoGoalie('GOALIE_FACED_7M_MISS')) openSecondary(appCtx, 'GOALIE_FACED_7M_MISS', "Face à quel gardien ?", goalies, "Cage Vide / Inconnu"); return; }
                if (type === 'GOAL' || type === '7M_GOAL') { if (!autoGoalie('GOALIE_CONCEDED')) openSecondary(appCtx, 'GOALIE_CONCEDED', "Qui a encaissé ?", goalies, "Cage Vide / Pas de Gardien"); return; }
                if (type === '7M_SAVE')  { openSecondary(appCtx, 'SHOOTER_MISSED_7M', "Qui a tiré ?", shooters, "Tireur Inconnu"); return; }
                if (type === '7M_CONCEDED') { openSecondary(appCtx, 'SHOOTER_SCORED_7M', "Qui a marqué ?", shooters, "Tireur Inconnu"); return; }
                // CORRECTION : « but encaissé » (bouton du gardien) = l'ADVERSAIRE marque (mode distinct, comme pour le 7m)
                if (type === 'CONCEDED') { openSecondary(appCtx, 'SHOOTER_SCORED', "Qui a marqué ?", shooters, "Tireur Inconnu"); return; }
                if (type === 'SAVE')     { openSecondary(appCtx, 'SHOOTER_MISSED', "Qui a tiré ?", shooters, "Tireur Inconnu"); return; }

                // --- Actions directes ---
                const fx = mkFx();
                let label = type;
                let shot = null;
                if (type === 'MISS') {
                    fx.stat(target, 'shots', 1);
                    label = 'TIR NON CADRÉ';
                    shot = { shooterId: target.id, goalieId: null, result: 'miss', seven: false, faced: false };
                } else if (type === '2MIN') {
                    fx.sanction(target, '2min');
                    fx.suspend(target, matchInfo.options.suspensionDuration * 60);
                    const n = target.stats.sanctions.filter(s => s === '2min').length;
                    label = `${n}x 2'`;
                    if (n >= 3) { fx.sanction(target, 'RED'); label += " + DQ (3x2')"; showNotification("3e exclusion : disqualification (carton rouge)"); }
                } else if (type === 'YELLOW') {
                    fx.sanction(target, 'YELLOW'); label = 'AVERTISSEMENT';
                } else if (type === 'RED') {
                    fx.sanction(target, 'RED'); fx.sanction(target, '2min');
                    fx.suspend(target, matchInfo.options.suspensionDuration * 60);
                    label = 'DISQUALIFICATION';
                } else if (type === 'BLUE') {
                    fx.sanction(target, 'BLUE'); label = 'CARTON BLEU';
                } else {
                    fx.sanction(target, type);
                }
                pushLog(appCtx, {
                    team: teamKey, action: label, actorNumber: target.number || target.role, actorName: target.lastname, details: '',
                    ...(shot ? { shot } : {})
                }, fx.list);
                cancelSelection();
            
}

export function assignSecondaryTarget(appCtx, secondary) {
    const { cancelSelection, mkFx, pendingAction, secondarySelection } = appCtx;
                const { target, teamKey, lastType } = pendingAction;
                const mode = secondarySelection.mode;
                const fx = mkFx();
                const opp = teamKey === 'home' ? 'guest' : 'home';
                const sid = secondary ? secondary.id : null;

                if (mode === 'GOALIE_FACED_7M_MISS') {
                    fx.stat(target, 'shots', 1);
                    pushLog(appCtx, { team: teamKey, action: 'JET DE 7M RATÉ', actorNumber: target.number, actorName: target.lastname,
                        details: secondary ? `Face à #${secondary.number} ${secondary.lastname}` : 'Cage vide',
                        shot: { shooterId: target.id, goalieId: sid, result: 'miss', seven: true, faced: !!secondary } }, fx.list);
                } else if (mode === 'SHOOTER_MISSED_7M' || mode === 'SHOOTER_MISSED') {
                    const seven = mode === 'SHOOTER_MISSED_7M';
                    fx.stat(target, 'saves', 1);
                    if (secondary) fx.stat(secondary, 'shots', 1);
                    pushLog(appCtx, { team: teamKey, action: seven ? '7m ARRÊT' : 'ARRÊT', actorNumber: target.number, actorName: target.lastname,
                        details: secondary ? `Sur tir de #${secondary.number} ${secondary.lastname}` : 'Tireur Inconnu',
                        shot: { shooterId: sid, goalieId: target.id, result: 'save', seven, faced: true } }, fx.list);
                } else if (mode === 'SHOOTER_SCORED_7M' || mode === 'SHOOTER_SCORED') {
                    // target = gardien qui encaisse ; secondary = tireur adverse ; le point va à l'équipe adverse
                    const seven = mode === 'SHOOTER_SCORED_7M';
                    fx.score(opp, 1);
                    fx.stat(target, 'conceded', 1);
                    if (secondary) { fx.stat(secondary, 'goals', 1); fx.stat(secondary, 'shots', 1); }
                    pushLog(appCtx, { team: opp, action: seven ? 'BUT 7m' : 'BUT', actorNumber: secondary ? secondary.number : '?',
                        actorName: secondary ? secondary.lastname : 'Inconnu', details: `Face à #${target.number} ${target.lastname}`,
                        shot: { shooterId: sid, goalieId: target.id, result: 'goal', seven, faced: true } }, fx.list);
                } else if (mode === 'GOALIE_CONCEDED') {
                    // target = tireur qui marque ; secondary = gardien adverse
                    const seven = lastType === '7M_GOAL';
                    fx.score(teamKey, 1);
                    fx.stat(target, 'goals', 1);
                    fx.stat(target, 'shots', 1);
                    if (secondary) fx.stat(secondary, 'conceded', 1);
                    pushLog(appCtx, { team: teamKey, action: seven ? 'BUT (7m)' : 'BUT', actorNumber: target.number, actorName: target.lastname,
                        details: secondary ? `Face à #${secondary.number} ${secondary.lastname}` : 'Cage vide',
                        shot: { shooterId: target.id, goalieId: sid, result: 'goal', seven, faced: !!secondary } }, fx.list);
                }
                cancelSelection();
            
}

export function assignGoalie(appCtx, g) {
        return assignSecondaryTarget(appCtx, g);
}

// ANNULER : défait réellement tout (score, stats, sanctions, exclusion en cours, temps mort)
export function undoLastAction(appCtx) {
    const { logs, matchData, revertEffects } = appCtx;
                if (!logs.value.length) return;
                const l = logs.value.pop();
                if (l.fx) { revertEffects(l.fx); }
                else if (l.action && l.action.includes('BUT')) { // anciens journaux (avant correction)
                    if (l.team === 'home') matchData.homeScore = Math.max(0, matchData.homeScore - 1); else matchData.guestScore = Math.max(0, matchData.guestScore - 1);
                }
            
}

export function endMatch(appCtx) {
    const { matchState, timer } = appCtx;
                if (confirm("Terminer le match et passer à la feuille d'arbitrage (rapports et signatures) ?\n\nVous pourrez revenir au match avec le bouton « Retour ».")) {
                    timer.running = false;
                    matchState.value = 'post-match';
                    saveToDB(appCtx, true);
                }
            
}

export async function fullReset(appCtx) {
    const { matchInfo, matchState, rt } = appCtx;
                if (confirm("Effacer DÉFINITIVEMENT ce match (sauvegarde de cet appareil comprise) et recommencer à zéro ?\n\nAssurez-vous d'avoir exporté le PDF.")) {
                    // Clôture définitive : un match signé passe en « finished » (verrouillé côté Firestore) avant l'effacement local
                    if (rt.db && matchState.value === 'post-match') {
                        try {
                            const snap = JSON.parse(JSON.stringify({ ...buildSnapshot(appCtx), status: 'finished' }));
                            await withTimeout(setDoc(doc(rt.db, 'matches', matchInfo.matchId || rt.matchDocId), snap), 4000);
                        } catch (e) { console.warn('Clôture cloud impossible', e); }
                    }
                    rt.resetting = true;
                    localStorage.removeItem('fdme_v4_backup');
                    localStorage.removeItem('fdme_match_id');
                    location.reload();
                }
            
}

export function toggleSanction(appCtx, p, type, teamKey) {
    const { countSanction, hasSanction, redCardModal, showNotification } = appCtx;
                const error = checkRules(appCtx, p, teamKey, type);
                if(error && !hasSanction(p, type) && type !== '2min') { showNotification(error); return; }
                if (!p.stats) return;

                if(type === '2min') {
                    const count = countSanction(p, '2min');
                    if(count >= 3) p.stats.sanctions = p.stats.sanctions.filter(s => s !== '2min');
                    else {
                         p.stats.sanctions.push('2min');
                         if(count + 1 === 3) { p.stats.sanctions.push('RED'); showNotification(`🟥 DISQUALIFICATION : ${p.lastname} a reçu sa 3ème exclusion !`); }
                    }
                } else {
                    if(hasSanction(p, type)) { 
                        const idx = p.stats.sanctions.indexOf(type); 
                        if(idx > -1) p.stats.sanctions.splice(idx, 1); 
                    }
                    else {
                        // --- NOUVEAU : Ouverture de la modale pour le carton rouge ---
                        if (type === 'RED') {
                            const count2min = countSanction(p, '2min');
                            // Si le joueur a déjà 3x 2min, pas besoin de demander, on met juste le rouge
                            if (count2min < 3) {
                                redCardModal.player = p;
                                redCardModal.teamKey = teamKey;
                                redCardModal.isOpen = true;
                                return;
                            }
                        }
                        
                        // Pour les autres sanctions (ou si le rouge a passé les filtres ci-dessus)
                        p.stats.sanctions.push(type);
                    }
                }
            
}
