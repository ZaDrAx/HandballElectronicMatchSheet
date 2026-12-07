// Démarrage du match, actions (buts, sanctions…), annulation, fin de match
import { doc, setDoc, getDoc } from './vendor.js';
import { localDateStr, withTimeout } from './utils.js';
import { createActionEffects } from './effects.js';

export function useMatchActions(ctx) {
            const { cancelSelection, config, countSanction, hasSanction, logs, matchData, matchInfo, matchState, opponentTeamPlayers, pendingAction, redCardModal, rt, secondarySelection, showNotification, teams, timer, formattedTimeUp } = ctx;
            const buildSnapshot = (...a) => ctx.buildSnapshot(...a); // fourni par un module créé plus tard
            const saveToDB = (...a) => ctx.saveToDB(...a); // fourni par un module créé plus tard
            const resolveRedCard = (with2Min) => {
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
            };


            const makeMatchId = () => {
                const d = (matchInfo.date || localDateStr()).replace(/-/g, '');
                const t = (matchInfo.time || '').replace(':', '');
                return `${d}-${t || 'XXXX'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
            };


            const addLatePlayer = (tKey) => {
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
            };


            const startMatch = async () => {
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
                matchInfo.matchId = (matchInfo.matchId || '').trim() || makeMatchId();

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
                
                setTimeout(() => saveToDB(true), 100);
            };

            // RULES LOGIC HELPERS
            const getTeamYellows = (teamKey) => {
                 let count = 0;
                 teams[teamKey].players.forEach(p => { if(p.stats && p.stats.sanctions.includes('YELLOW')) count++; });
                 return count;
            };

            const getStaffYellows = (teamKey) => {
                 let count = 0;
                 teams[teamKey].staff.forEach(s => { if(s.stats && s.stats.sanctions.includes('YELLOW')) count++; });
                 return count;
            };


            const checkRules = (target, teamKey, type) => {
                if(type === 'YELLOW') {
                    if(!target.stats) return null; // Safe check
                    if(target.stats.sanctions.includes('YELLOW')) return "Ce joueur a déjà un avertissement.";
                    if(target.stats.sanctions.includes('2min')) return "Joueur déjà exclu (2'), pas d'avertissement possible.";
                    if(!target.role && getTeamYellows(teamKey) >= 3) return "L'équipe a déjà atteint 3 avertissements.";
                    if(target.role && getStaffYellows(teamKey) >= 1) return "Le staff a déjà reçu un avertissement.";
                }
                return null;
            };


            // --- Effets réversibles : chaque action enregistre ce qu'elle modifie, ce qui permet un « Annuler » complet ---
            const { mkFx, findPerson, revertEffects } = createActionEffects({ matchData, teams });

            // Chaque ligne du journal porte maintenant la période et des identifiants structurés (plus de recherche dans du texte)
            const pushLog = (entry, fxList) => {
                logs.value.push({
                    timeStr: formattedTimeUp.value, period: timer.period, score: `${matchData.homeScore}-${matchData.guestScore}`,
                    ...entry, fx: fxList || []
                });
            };

            const sortNumeric = (a, b) => (parseInt(a.number) || 999) - (parseInt(b.number) || 999);

            const openSecondary = (mode, title, list, nullText) => {
                secondarySelection.mode = mode; secondarySelection.title = title; secondarySelection.list = list;
                secondarySelection.nullOptionText = nullText; secondarySelection.isOpen = true;
            };


            const processAction = (type) => {
                const { target, teamKey } = pendingAction;
                if (!target) return;
                const error = checkRules(target, teamKey, type);
                if(error) { showNotification(error); cancelSelection(); return; }
                pendingAction.lastType = type;

                const all = [...opponentTeamPlayers.value];
                const goalies = all.filter(p => p.isGoalie).sort(sortNumeric);
                const shooters = [...all].sort(sortNumeric);

                const autoGoalie = (mode) => {
                    if (goalies.length > 1) return false;
                    secondarySelection.mode = mode;
                    assignSecondaryTarget(goalies[0] || null);
                    return true;
                };
                if (type === '7M_MISS')  { if (!autoGoalie('GOALIE_FACED_7M_MISS')) openSecondary('GOALIE_FACED_7M_MISS', "Face à quel gardien ?", goalies, "Cage Vide / Inconnu"); return; }
                if (type === 'GOAL' || type === '7M_GOAL') { if (!autoGoalie('GOALIE_CONCEDED')) openSecondary('GOALIE_CONCEDED', "Qui a encaissé ?", goalies, "Cage Vide / Pas de Gardien"); return; }
                if (type === '7M_SAVE')  { openSecondary('SHOOTER_MISSED_7M', "Qui a tiré ?", shooters, "Tireur Inconnu"); return; }
                if (type === '7M_CONCEDED') { openSecondary('SHOOTER_SCORED_7M', "Qui a marqué ?", shooters, "Tireur Inconnu"); return; }
                // CORRECTION : « but encaissé » (bouton du gardien) = l'ADVERSAIRE marque (mode distinct, comme pour le 7m)
                if (type === 'CONCEDED') { openSecondary('SHOOTER_SCORED', "Qui a marqué ?", shooters, "Tireur Inconnu"); return; }
                if (type === 'SAVE')     { openSecondary('SHOOTER_MISSED', "Qui a tiré ?", shooters, "Tireur Inconnu"); return; }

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
                pushLog({
                    team: teamKey, action: label, actorNumber: target.number || target.role, actorName: target.lastname, details: '',
                    ...(shot ? { shot } : {})
                }, fx.list);
                cancelSelection();
            };


            const assignSecondaryTarget = (secondary) => {
                const { target, teamKey, lastType } = pendingAction;
                const mode = secondarySelection.mode;
                const fx = mkFx();
                const opp = teamKey === 'home' ? 'guest' : 'home';
                const sid = secondary ? secondary.id : null;

                if (mode === 'GOALIE_FACED_7M_MISS') {
                    fx.stat(target, 'shots', 1);
                    pushLog({ team: teamKey, action: 'JET DE 7M RATÉ', actorNumber: target.number, actorName: target.lastname,
                        details: secondary ? `Face à #${secondary.number} ${secondary.lastname}` : 'Cage vide',
                        shot: { shooterId: target.id, goalieId: sid, result: 'miss', seven: true, faced: !!secondary } }, fx.list);
                } else if (mode === 'SHOOTER_MISSED_7M' || mode === 'SHOOTER_MISSED') {
                    const seven = mode === 'SHOOTER_MISSED_7M';
                    fx.stat(target, 'saves', 1);
                    if (secondary) fx.stat(secondary, 'shots', 1);
                    pushLog({ team: teamKey, action: seven ? '7m ARRÊT' : 'ARRÊT', actorNumber: target.number, actorName: target.lastname,
                        details: secondary ? `Sur tir de #${secondary.number} ${secondary.lastname}` : 'Tireur Inconnu',
                        shot: { shooterId: sid, goalieId: target.id, result: 'save', seven, faced: true } }, fx.list);
                } else if (mode === 'SHOOTER_SCORED_7M' || mode === 'SHOOTER_SCORED') {
                    // target = gardien qui encaisse ; secondary = tireur adverse ; le point va à l'équipe adverse
                    const seven = mode === 'SHOOTER_SCORED_7M';
                    fx.score(opp, 1);
                    fx.stat(target, 'conceded', 1);
                    if (secondary) { fx.stat(secondary, 'goals', 1); fx.stat(secondary, 'shots', 1); }
                    pushLog({ team: opp, action: seven ? 'BUT 7m' : 'BUT', actorNumber: secondary ? secondary.number : '?',
                        actorName: secondary ? secondary.lastname : 'Inconnu', details: `Face à #${target.number} ${target.lastname}`,
                        shot: { shooterId: sid, goalieId: target.id, result: 'goal', seven, faced: true } }, fx.list);
                } else if (mode === 'GOALIE_CONCEDED') {
                    // target = tireur qui marque ; secondary = gardien adverse
                    const seven = lastType === '7M_GOAL';
                    fx.score(teamKey, 1);
                    fx.stat(target, 'goals', 1);
                    fx.stat(target, 'shots', 1);
                    if (secondary) fx.stat(secondary, 'conceded', 1);
                    pushLog({ team: teamKey, action: seven ? 'BUT (7m)' : 'BUT', actorNumber: target.number, actorName: target.lastname,
                        details: secondary ? `Face à #${secondary.number} ${secondary.lastname}` : 'Cage vide',
                        shot: { shooterId: target.id, goalieId: sid, result: 'goal', seven, faced: !!secondary } }, fx.list);
                }
                cancelSelection();
            };


            const assignGoalie = (g) => assignSecondaryTarget(g);


            // ANNULER : défait réellement tout (score, stats, sanctions, exclusion en cours, temps mort)
            const undoLastAction = () => {
                if (!logs.value.length) return;
                const l = logs.value.pop();
                if (l.fx) { revertEffects(l.fx); }
                else if (l.action && l.action.includes('BUT')) { // anciens journaux (avant correction)
                    if (l.team === 'home') matchData.homeScore = Math.max(0, matchData.homeScore - 1); else matchData.guestScore = Math.max(0, matchData.guestScore - 1);
                }
            };


            const endMatch = () => {
                if (confirm("Terminer le match et passer à la feuille d'arbitrage (rapports et signatures) ?\n\nVous pourrez revenir au match avec le bouton « Retour ».")) {
                    timer.running = false;
                    matchState.value = 'post-match';
                    saveToDB(true);
                }
            };

            const fullReset = async () => {
                if (confirm("Effacer DÉFINITIVEMENT ce match (sauvegarde de cet appareil comprise) et recommencer à zéro ?\n\nAssurez-vous d'avoir exporté le PDF.")) {
                    // Clôture définitive : un match signé passe en « finished » (verrouillé côté Firestore) avant l'effacement local
                    if (rt.db && matchState.value === 'post-match') {
                        try {
                            const snap = JSON.parse(JSON.stringify({ ...buildSnapshot(), status: 'finished' }));
                            await withTimeout(setDoc(doc(rt.db, 'matches', matchInfo.matchId || rt.matchDocId), snap), 4000);
                        } catch (e) { console.warn('Clôture cloud impossible', e); }
                    }
                    rt.resetting = true;
                    localStorage.removeItem('fdme_v4_backup');
                    localStorage.removeItem('fdme_match_id');
                    location.reload();
                }
            };

            const confirmReset = fullReset;


            const toggleSanction = (p, type, teamKey) => {
                const error = checkRules(p, teamKey, type);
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
            };
            
            return { resolveRedCard, makeMatchId, addLatePlayer, startMatch, getTeamYellows, getStaffYellows, checkRules, mkFx, findPerson, revertEffects, pushLog, sortNumeric, openSecondary, processAction, assignSecondaryTarget, assignGoalie, undoLastAction, endMatch, fullReset, confirmReset, toggleSanction };
}
