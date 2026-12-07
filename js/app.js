// Application Vue : état du match, actions, chrono, sauvegarde (voir README.md pour la carte du code)
import { ref, reactive, computed, onMounted, watch, onUnmounted, nextTick,
         initializeApp, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
         doc, setDoc, getDoc, collection, addDoc, getDocs } from './vendor.js';
import { firebaseConfig } from './config/firebase-config.js';
import { localDateStr, withTimeout, hexToRgb } from './utils.js';
import { predefinedCategories, predefinedCompetitions } from './constants.js';
import { useTimer } from './use-timer.js';
import { useMatchActions } from './use-match-actions.js';
import { useSignatures } from './use-signatures.js';
import { useSync } from './use-sync.js';
import { computeTableStats as computeStats } from './stats.js';
import { generatePDFReport as buildPdfReport } from './pdf-report.js';

export const App = {
        setup() {
            const rt = {};

            const matchState = ref('config');

            const hasSavedData = ref(false);

            const isEditMode = ref(false);

            const editTimer = reactive({ min: 0, sec: 0 });

            const dbStatusText = ref('OFFLINE');

            const dbStatusClass = ref('bg-secondary');


            const timer = reactive({ seconds: 0, running: false, period: 1 });

            const logs = ref([]);

            const savedTeams = ref([]);


            // --- GESTION CATÉGORIES ---
            const selectedCategory = ref('');


            const onCategoryChange = () => {
                if (selectedCategory.value !== 'OTHER') {
                    matchInfo.category = selectedCategory.value;
                } else {
                    matchInfo.category = ''; 
                }
            };


            const syncCategorySelect = () => {
                if (!matchInfo.category) {
                    selectedCategory.value = '';
                } else if (predefinedCategories.includes(matchInfo.category)) {
                    selectedCategory.value = matchInfo.category;
                } else {
                    selectedCategory.value = 'OTHER';
                }
            };
            

            // --- GESTION COMPÉTITIONS ---
            const selectedCompetition = ref('');


            const onCompetitionChange = () => {
                if (selectedCompetition.value !== 'OTHER') {
                    matchInfo.competition = selectedCompetition.value;
                } else {
                    matchInfo.competition = ''; 
                }
            };


            const syncCompetitionSelect = () => {
                if (!matchInfo.competition) {
                    selectedCompetition.value = '';
                } else if (predefinedCompetitions.includes(matchInfo.competition)) {
                    selectedCompetition.value = matchInfo.competition;
                } else {
                    selectedCompetition.value = 'OTHER';
                }
            };


            // STATE FOR PERIOD END & BREAK
            const isPeriodEnded = ref(false);

            const isInBreak = ref(false);

            const breakSeconds = ref(0);
            

            // TOAST NOTIFICATION STATE
            const notification = reactive({ show: false, message: '', type: 'error' });

            rt.notificationTimeout = undefined;
            

            const showNotification = (msg, type = 'error') => {
                notification.message = msg;
                notification.type = type;
                notification.show = false; 
                
                setTimeout(() => { 
                    notification.show = true; 
                    clearTimeout(rt.notificationTimeout); 
                    rt.notificationTimeout = setTimeout(() => { notification.show = false; }, 7000); 
                }, 10);
            };


            const matchData = reactive({ homeName: 'DOMICILE', homeColor: '#0d6efd', guestName: 'VISITEUR', guestColor: '#dc3545', homeScore: 0, guestScore: 0 });

            const config = reactive({
                homePlayers: [{id:1, number:'', isGoalie:false, isPresent:false, firstname:'', lastname:''}],
                homeStaff: [{id:100, role:'A', firstname:'', lastname:'', isPresent:false}],
                guestPlayers: [{id:2, number:'', isGoalie:false, isPresent:false, firstname:'', lastname:''}],
                guestStaff: [{id:200, role:'A', firstname:'', lastname:'', isPresent:false}]
            });

            const matchInfo = reactive({ 
                matchId: '', 
                date: localDateStr(), // date LOCALE du jour (et non UTC)
                time: '', // Vide
                location: '', 
                category: '', 
                competition: '', 
                officials: { arb1: '', arb2: '', sec: '', chrono: '' }, 
                // Options vides (null) pour forcer la saisie
                options: { halfDuration: null, periods: null, breakDuration: null, suspensionDuration: null, extraDuration: 5 }, 
                signatures: { arb1: null, arb2: null, sec: null, chrono: null },
                reports: {general: '', disciplinary: {} }
            });

            const teams = reactive({ home: { players: [], staff: [], timeouts: 0, timeoutsInHalf: 0 }, guest: { players: [], staff: [], timeouts: 0, timeoutsInHalf: 0 } });
            

            const pendingAction = reactive({target:null, teamKey:null, lastType: ''});
            

            // TIMER MODAL VARS
            const isTimerModalOpen = ref(false);

            const timerModal = reactive({
                remaining: { min: 0, sec: 0 },
                elapsed: { min: 0, sec: 0 }
            });
            

            // TIMEOUT MODAL VARS (NEW)
            const isTimeoutModalOpen = ref(false);

            const timeoutCount = ref(60);

            rt.timeoutIntervalId = null;

            const currentTimeoutTeam = ref(null);
            

            const secondarySelection = reactive({
                isOpen: false,
                mode: '', 
                title: '',
                list: [],
                nullOptionText: ''
            });


            // MODALE CARTON ROUGE (EDITION)
            const redCardModal = reactive({ isOpen: false, player: null, teamKey: null });


            // --- GESTION DES NOTES RAPIDES ---
            const isNoteModalOpen = ref(false);

            const noteType = ref('general'); // 'general' ou 'disciplinary'

            const noteText = ref('');

            const noteTargetId = ref(null);

            const noteInputRef = ref(null);


            const openNoteModal = () => {
                isNoteModalOpen.value = true;
                noteType.value = 'general';
                noteText.value = '';
                noteTargetId.value = null;
                // Focus auto sur le champ texte
                nextTick(() => { if(noteInputRef.value) noteInputRef.value.focus(); });
            };


            const closeNoteModal = () => { isNoteModalOpen.value = false; };


            const saveNote = () => {
                if (!noteText.value.trim()) { closeNoteModal(); return; }

                const timestamp = `[${formattedTimeUp.value}]`;
                const content = `${timestamp} ${noteText.value.trim()}`;

                if (noteType.value === 'general') {
                    // Ajout aux observations générales
                    const current = matchInfo.reports.general || "";
                    matchInfo.reports.general = current + (current ? "\n" : "") + content;
                    showNotification("📝 Note ajoutée aux Observations", "success");
                } 
                else if (noteType.value === 'disciplinary') {
                    if (noteTargetId.value) {
                        // Ajout au rapport disciplinaire du joueur
                        const current = matchInfo.reports.disciplinary[noteTargetId.value] || "";
                        matchInfo.reports.disciplinary[noteTargetId.value] = current + (current ? "\n" : "") + content;
                        showNotification("📝 Rapport disciplinaire mis à jour", "success");
                    } else {
                        // Si pas de joueur sélectionné, on met dans général avec tag
                        const current = matchInfo.reports.general || "";
                        matchInfo.reports.general = current + (current ? "\n" : "") + `[DISCIPLINE] ${content}`;
                        showNotification("📝 Note ajoutée (Général)", "success");
                    }
                }
                closeNoteModal();
            };

           // --- ÉTAT DE SYNCHRO / RÉSEAU ---

            rt.db = undefined;

            rt.matchDocId = localStorage.getItem('fdme_match_id') || `match_${Date.now()}`;

            rt.syncError = false;      // dernière écriture cloud en erreur ou en attente

            rt.resetting = false;      // évite de réécrire la sauvegarde pendant une remise à zéro

            rt.protectBackup = false;  // une sauvegarde existante ne doit pas être écrasée par un écran vierge

            rt.breakEndMs = 0;

            rt.lastTickMs = Date.now();

            rt.cloudInFlight = false;

            rt.cloudDirty = false;


            // SORTING LOGIC
            const genericSort = (a, b) => {
                if (a.isGoalie && !b.isGoalie) return -1;
                if (!a.isGoalie && b.isGoalie) return 1;
                return (parseInt(a.number) || 999) - (parseInt(b.number) || 999);
            };


            const sortedHomeConfig = computed(() => [...config.homePlayers].sort((a,b) => (b.isPresent - a.isPresent) || genericSort(a,b)));

            const sortedGuestConfig = computed(() => [...config.guestPlayers].sort((a,b) => (b.isPresent - a.isPresent) || genericSort(a,b)));


            const sortedHomePlayers = computed(() => [...teams.home.players].sort(genericSort));

            const sortedGuestPlayers = computed(() => [...teams.guest.players].sort(genericSort));
            

            const reversedLogs = computed(() => [...logs.value].reverse());
            

            // OPPONENT LOGIC
            const opponentTeamPlayers = computed(() => pendingAction.teamKey==='home' ? teams.guest.players : teams.home.players);


            // SANCTIONED PLAYERS COMPUTED (SAFE MODE)
            const sanctionedHome = computed(() => [...teams.home.players, ...teams.home.staff].filter(p => p.stats && p.stats.sanctions && p.stats.sanctions.length > 0));

            const sanctionedGuest = computed(() => [...teams.guest.players, ...teams.guest.staff].filter(p => p.stats && p.stats.sanctions && p.stats.sanctions.length > 0));


            // COMPUTED STATS FOR BREAK (SAFE MODE)
            const getTeamStats = (teamKey) => {
                const list = [...teams[teamKey].players, ...teams[teamKey].staff];
                let yellow = 0, twoMin = 0, red = 0;
                list.forEach(p => {
                    if(p.stats && p.stats.sanctions) {
                        yellow += p.stats.sanctions.filter(s => s === 'YELLOW').length;
                        twoMin += p.stats.sanctions.filter(s => s === '2min').length;
                        red += p.stats.sanctions.filter(s => s === 'RED').length;
                    }
                });
                return { yellow, twoMin, red };
            };

            const statsHome = computed(() => getTeamStats('home'));

            const statsGuest = computed(() => getTeamStats('guest'));


            // Détecter les joueurs ayant un carton Rouge ou Bleu
            const playersWithSeriousSanctions = computed(() => {
                const all = [
                    ...teams.home.players, ...teams.home.staff,
                    ...teams.guest.players, ...teams.guest.staff
                ];
                return all.filter(p => 
                    p.stats && p.stats.sanctions && 
                    (p.stats.sanctions.includes('RED') || p.stats.sanctions.includes('BLUE'))
                );
            });


            // Vérifier si les rapports obligatoires sont remplis
            const isReportComplete = computed(() => {
                return playersWithSeriousSanctions.value.every(p => {
                    const report = matchInfo.reports.disciplinary[p.id];
                    return report && report.trim().length > 5; 
                });
            });



            const missingReportNames = computed(() => playersWithSeriousSanctions.value
                .filter(p => { const r = matchInfo.reports.disciplinary[p.id]; return !(r && r.trim().length > 5); })
                .map(p => `#${p.number || p.role} ${p.lastname}`));


            // LOGIC CREATOR & OTHERS
            const isCreatorOpen=ref(false); 

            const teamCreator = reactive({ season: '2025-2026', clubName: '', name: '', color: '#0d6efd', players: [], staff: [] });

            const isSelectorOpen=ref(false); 

            const selectorFilters=reactive({season:'',club:''}); 

            const activeSelectorSide=ref('home'); 

            const selectedClubInCreator=ref(''); 

            const isNewClubMode=ref(false);
            

            const availableClubsForCreator=computed(()=>[...new Set(savedTeams.value.map(t=>t.clubName).filter(Boolean))].sort());

            const uniqueSeasons=computed(()=>[...new Set(savedTeams.value.map(t=>t.season).filter(Boolean))].sort().reverse());

            const uniqueClubs=computed(()=>selectorFilters.season?[...new Set(savedTeams.value.filter(t=>t.season===selectorFilters.season).map(t=>t.clubName))].sort():[]);

            const filteredTeamsForSelector=computed(()=>savedTeams.value.filter(t=>t.season===selectorFilters.season&&t.clubName===selectorFilters.club));
            

            // --- GESTION DU CRÉATEUR D'ÉQUIPE (HIERARCHIE SAISON -> CLUB -> ÉQUIPE) ---
            
            const selectedTeamDropdown = ref(""); 

            const editingTeamId = ref(null);  // null = Mode Création


            // 1. Liste filtrée des équipes pour le Club et la Saison sélectionnés
            const teamsForCurrentClub = computed(() => {
                if (!teamCreator.clubName || !teamCreator.season) return [];
                return savedTeams.value.filter(t => 
                    t.clubName === teamCreator.clubName && 
                    t.season === teamCreator.season
                );
            });


            // 2. Fonction utilitaire pour préparer un formulaire vierge (mais en gardant le contexte si demandé)
            const prepareNewTeamForm = (keepContext = false) => {
                editingTeamId.value = null;
                
                // On vide les données spécifiques à l'équipe
                teamCreator.name = '';
                teamCreator.color = '#0d6efd';
                teamCreator.players = [];
                teamCreator.staff = [];
                addCreatorRow('players'); // Ligne vide par défaut

                if (!keepContext) {
                    // Reset total (à l'ouverture de la modale)
                    teamCreator.season = '2025-2026';
                    teamCreator.clubName = '';
                    selectedClubInCreator.value = "";
                    isNewClubMode.value = false;
                    selectedTeamDropdown.value = "";
                }
            };


            // 3. Changement Saison ou Club -> Reset sélection équipe
            const onSeasonOrClubChange = () => {
                selectedTeamDropdown.value = ""; 
                prepareNewTeamForm(true); // Garde Saison/Club, vide le reste
            };


            // 4. Changement Club (Selecteur)
            const onCreatorClubChange = () => { 
                if(selectedClubInCreator.value === 'OTHER') { 
                    isNewClubMode.value = true; 
                    teamCreator.clubName = ''; 
                    prepareNewTeamForm(true); // Nouveau club = forcément nouvelle équipe
                } else { 
                    isNewClubMode.value = false; 
                    teamCreator.clubName = selectedClubInCreator.value; 
                    onSeasonOrClubChange(); 
                }
            };


            // 5. Changement Dropdown Équipe
            const onTeamDropdownChange = () => {
                if (selectedTeamDropdown.value === 'NEW_TEAM') {
                    // --- MODE CRÉATION DANS CLUB EXISTANT ---
                    prepareNewTeamForm(true); 
                    // Petit focus UX sur le champ nom
                    nextTick(() => { 
                        const input = document.querySelector('input[placeholder="Nom (ex: U18 M1)"]');
                        if(input) input.focus();
                    });
                } else {
                    // --- MODE ÉDITION ---
                    const teamToEdit = savedTeams.value.find(t => (t.firestoreId || t.id) === selectedTeamDropdown.value);
                    
                    if (teamToEdit) {
                        editingTeamId.value = teamToEdit.firestoreId || teamToEdit.id;
                        
                        // Copie des données (Joueurs, Staff, Couleur, Nom)
                        teamCreator.name = teamToEdit.name;
                        teamCreator.color = teamToEdit.color;
                        teamCreator.players = JSON.parse(JSON.stringify(teamToEdit.players));
                        teamCreator.staff = JSON.parse(JSON.stringify(teamToEdit.staff));
                    }
                }
            };


            // 6. Ouverture de la modale
            const openCreator = () => { 
                isSelectorOpen.value = false; 
                isCreatorOpen.value = true; 
                prepareNewTeamForm(false); // Reset total
            };


            const closeCreator = () => isCreatorOpen.value=false;

            const openSelector = (s) => { activeSelectorSide.value=s; isSelectorOpen.value=true; }; 

            const closeSelector = () => isSelectorOpen.value=false;

            const addCreatorRow = (t) => t==='players' ? teamCreator.players.push({number:'', lastname:'', firstname:'', isGoalie:false}) : teamCreator.staff.push({role:'', lastname:'', firstname:''});

            const removeCreatorRow = (t, i) => t==='players' ? teamCreator.players.splice(i, 1) : teamCreator.staff.splice(i, 1);
            

            const saveCreatorToDB = async () => { 
                // Validations
                if(!teamCreator.season) { showNotification("⚠️ La saison est obligatoire !"); return; }
                if(!teamCreator.clubName) { showNotification("⚠️ Le club est obligatoire !"); return; }
                if(!teamCreator.name) { showNotification("⚠️ Le nom d'équipe est obligatoire !"); return; }

                const teamData = JSON.parse(JSON.stringify(teamCreator)); 
                
                try {
                    if(rt.db) { 
                        // --- MODE ONLINE ---
                        if (editingTeamId.value) {
                            // MISE À JOUR
                            await setDoc(doc(rt.db, 'teams', editingTeamId.value), teamData, { merge: true });
                            
                            // Update local
                            const idx = savedTeams.value.findIndex(t => t.firestoreId === editingTeamId.value);
                            if(idx !== -1) savedTeams.value[idx] = { firestoreId: editingTeamId.value, ...teamData };
                            
                            showNotification("✅ Équipe mise à jour !", 'success');
                        } else {
                            // CRÉATION
                            const isDuplicate = savedTeams.value.some(t => 
                                t.season === teamData.season && 
                                t.clubName.toLowerCase() === teamData.clubName.toLowerCase() && 
                                t.name.toLowerCase() === teamData.name.toLowerCase()
                            );
                            if (isDuplicate) { showNotification("⛔ Cette équipe existe déjà !", 'error'); return; }

                            const docRef = await addDoc(collection(rt.db, 'teams'), teamData); 
                            savedTeams.value.push({ firestoreId: docRef.id, ...teamData }); 
                            showNotification("✅ Équipe créée !", 'success');
                        }
                    } else { 
                        // --- MODE OFFLINE ---
                        if (editingTeamId.value) {
                            const idx = savedTeams.value.findIndex(t => t.id === editingTeamId.value);
                            if (idx !== -1) savedTeams.value[idx] = teamData;
                            showNotification("💾 Mise à jour (Local)", 'success');
                        } else {
                            teamData.id = Date.now(); 
                            savedTeams.value.push(teamData); 
                            showNotification("💾 Création (Local)", 'success');
                        }
                        localStorage.setItem('fdme_saved_teams', JSON.stringify(savedTeams.value)); 
                    } 
                    
                    // Après succès, on vide le formulaire proprement pour éviter la confusion
                    prepareNewTeamForm(false);
                    closeCreator(); 

                } catch(e) {
                    console.error(e);
                    showNotification("❌ Erreur technique");
                }
            };


            const confirmSelection = (t) => { const s = activeSelectorSide.value; const copyP = t.players.map(p=>({...p, id:Date.now()+Math.random(), isPresent:false})); const copyS = t.staff.map(st=>({...st, id:Date.now()+Math.random()})); if(s==='home') { matchData.homeName=t.clubName+' '+t.name; matchData.homeColor=t.color; config.homePlayers=copyP; config.homeStaff=copyS; } else { matchData.guestName=t.clubName+' '+t.name; matchData.guestColor=t.color; config.guestPlayers=copyP; config.guestStaff=copyS; } closeSelector(); };

            const generateRandomForCreator = () => { teamCreator.name="Test Team"; teamCreator.players=Array.from({length:10}, (_,i)=>({number:i+1, lastname:`NOM${i+1}`, firstname:`Prénom${i+1}`, isGoalie:i===0})); };


            const addConfigPlayer = (t) => config[t+'Players'].push({id:Date.now(), number:'', isGoalie:false, isPresent:false, lastname:'', firstname:''});

            const addConfigStaff = (t) => config[t+'Staff'].push({id:Date.now(), role:'', lastname:'', firstname:'', isPresent:false});

            const removeListRaw = (listKey, idx) => config[listKey].splice(idx, 1);

            const formatLastname = (o) => o.lastname = (o.lastname||'').toUpperCase();

            const formatFirstname = (o) => o.firstname = (o.firstname||'').charAt(0).toUpperCase() + (o.firstname||'').slice(1);

            const countPresent = (list) => list.filter(p=>p.isPresent).length;
            
  

            const toggleEditMode = () => {
                if(timer.running) return alert("Pausez le chrono pour éditer !");
                isEditMode.value = !isEditMode.value;
            };
            

            const selectActionTarget = (team, t) => { pendingAction.teamKey = team; pendingAction.target = t; };

            const cancelSelection = () => { pendingAction.target = null; secondarySelection.isOpen = false; };
            

            const fetchSavedTeams = async () => { 
                if(rt.db) { 
                    try { 
                        const s = await getDocs(collection(rt.db, 'teams')); 
                        savedTeams.value = s.docs.map(d => {
                            const data = d.data();
                            return { firestoreId: d.id, ...data }; 
                        }); 
                    }
                    catch(e) { console.log('Offline / Erreur fetch', e); }
                } else {
                    const local = localStorage.getItem('fdme_saved_teams');
                    if(local) savedTeams.value = JSON.parse(local);
                }
            };
            

            // KEYBOARD LISTENER
            const handleKeydown = (e) => {
                if (e.key === 'Escape') {
                    if (secondarySelection.isOpen) cancelSelection();
                    else if (pendingAction.target) cancelSelection();
                    else if (isTimerModalOpen.value) { isTimerModalOpen.value = false; isEditMode.value = false; }
                    else if (isTimeoutModalOpen.value) closeTimeoutModal();
                    else if (redCardModal.isOpen) redCardModal.isOpen = false;
                    else if (isCreatorOpen.value) closeCreator();
                    else if (isSelectorOpen.value) closeSelector();
                    else if (notification.show) notification.show = false;
                    else if (isEditMode.value) isEditMode.value = false; // Exit Edit Mode
                }
                else if (e.code === 'Space') {
                    const tag = e.target.tagName.toLowerCase();
                    if (tag === 'input' || tag === 'textarea') return;
                    e.preventDefault();
                    if (matchState.value === 'live' && !isPeriodEnded.value && !isInBreak.value && !isTimeoutModalOpen.value && !isTimerModalOpen.value && !secondarySelection.isOpen && !pendingAction.target) {
                        toggleTimer();
                    }
                }
                else if (e.key === 'Enter') {
                    if (isTimerModalOpen.value) saveTimer();
                    if (notification.show) notification.show = false;
                }
            };
            

            const hasSanction = (p, type) => p.stats && p.stats.sanctions && p.stats.sanctions.includes(type);

            const countSanction = (p, type) => p.stats && p.stats.sanctions ? p.stats.sanctions.filter(s => s === type).length : 0;

            // Écran toujours allumé pendant le match (évite la veille de la tablette)
            rt.wakeLock = null;

            rt.mainIntervalId = null;

            onMounted(() => {
                refreshRestoreInfo();
                fetchSavedTeams();
                rt.mainIntervalId = setInterval(tick, 250);
                window.addEventListener('keydown', handleKeydown);
                document.addEventListener('visibilitychange', () => {
                    if (document.hidden) saveToDB(true);
                    else if (matchState.value === 'live') requestWakeLock();
                });
                window.addEventListener('pagehide', () => saveToDB(true));
                watch(matchState, (s) => {
                    if (s === 'live') requestWakeLock();
                    if (s === 'post-match') nextTick(restoreSignatures);
                });
            });


            onUnmounted(() => {
                window.removeEventListener('keydown', handleKeydown);
                if (rt.mainIntervalId) clearInterval(rt.mainIntervalId);
            });


            // Sauvegarde déclenchée par TOUT changement (score, sanctions, notes, rapports, signatures...), regroupée sur 1,5 s
            rt.saveDebounce = null;

            // --- CALCUL DES STATS DÉTAILLÉES POUR LE TABLEAU HTML ---
            const computeTableStats = (player, teamKey) => computeStats(logs.value, player);

            // Fonction pour convertir HEX (#ffffff) en RGB [255,255,255] pour le PDF
            

           const generatePDFReport = () => buildPdfReport({ computeTableStats, logs, matchData, matchInfo, teams });



            // --- Composition : chaque module reçoit le contexte partagé (ctx) et lui ajoute ses fonctions ---
            const ctx = { breakSeconds, cancelSelection, config, countSanction, currentTimeoutTeam, dbStatusClass, dbStatusText, hasSanction, hasSavedData, isEditMode, isInBreak, isPeriodEnded, isTimeoutModalOpen, isTimerModalOpen, logs, matchData, matchInfo, matchState, opponentTeamPlayers, pendingAction, redCardModal, rt, secondarySelection, showNotification, syncCategorySelect, syncCompetitionSelect, teams, timeoutCount, timer, timerModal };
            const { formattedTimeUp, isExtraPeriod, periodLimitSec, formattedTimeDown, periodName, formattedBreakTime, toggleTimer, tickSuspensions, getRemainingSuspension, formatSuspensionTime, openTimerModal, updateTimerFromElapsed, updateTimerFromRemaining, saveTimer, resetHalfTimeouts, cyclePeriod, adjustTimeout, canTakeTimeout, triggerTimeout, cancelTimeout, closeTimeoutModal, startBreak, startNextPeriod, closePeriodOverlay, tick } = useTimer(ctx); Object.assign(ctx, { formattedTimeUp, isExtraPeriod, periodLimitSec, formattedTimeDown, periodName, formattedBreakTime, toggleTimer, tickSuspensions, getRemainingSuspension, formatSuspensionTime, openTimerModal, updateTimerFromElapsed, updateTimerFromRemaining, saveTimer, resetHalfTimeouts, cyclePeriod, adjustTimeout, canTakeTimeout, triggerTimeout, cancelTimeout, closeTimeoutModal, startBreak, startNextPeriod, closePeriodOverlay, tick });
            const { resolveRedCard, makeMatchId, addLatePlayer, startMatch, getTeamYellows, getStaffYellows, checkRules, mkFx, findPerson, revertEffects, pushLog, sortNumeric, openSecondary, processAction, assignSecondaryTarget, assignGoalie, undoLastAction, endMatch, fullReset, confirmReset, toggleSanction } = useMatchActions(ctx); Object.assign(ctx, { resolveRedCard, makeMatchId, addLatePlayer, startMatch, getTeamYellows, getStaffYellows, checkRules, mkFx, findPerson, revertEffects, pushLog, sortNumeric, openSecondary, processAction, assignSecondaryTarget, assignGoalie, undoLastAction, endMatch, fullReset, confirmReset, toggleSanction });
            const { drawingState, canvas_arb1, canvas_arb2, canvas_sec, canvas_chrono, getCanvasRef, getPos, startDrawing, draw, stopDrawing, clearSig, redrawSig, restoreSignatures } = useSignatures(ctx); Object.assign(ctx, { drawingState, canvas_arb1, canvas_arb2, canvas_sec, canvas_chrono, getCanvasRef, getPos, startDrawing, draw, stopDrawing, clearSig, redrawSig, restoreSignatures });
            const { setOnlineStatus, checkInternetConnection, refreshRestoreInfo, loadBackup, restoreLabel, requestWakeLock, buildSnapshot, saveToDB, scheduleSave } = useSync(ctx); Object.assign(ctx, { setOnlineStatus, checkInternetConnection, refreshRestoreInfo, loadBackup, restoreLabel, requestWakeLock, buildSnapshot, saveToDB, scheduleSave });

            return {
                matchState, hasSavedData, matchData, config, matchInfo, teams, timer, logs, isEditMode, editTimer,
                formattedTimeUp, formattedTimeDown, periodName, sortedHomeConfig, sortedGuestConfig, sortedHomePlayers, sortedGuestPlayers, reversedLogs, pendingAction, opponentTeamPlayers, notification,
                startMatch, loadBackup, fullReset, toggleTimer, toggleEditMode, addLatePlayer, cyclePeriod, adjustTimeout, confirmReset, restoreLabel, periodLimitSec, missingReportNames,
                selectActionTarget, cancelSelection, processAction, assignGoalie, getRemainingSuspension, triggerTimeout, canTakeTimeout, undoLastAction, endMatch,
                removeListRaw, formatLastname, formatFirstname, generatePDFReport, countPresent,
                openCreator, openSelector, closeCreator, closeSelector, addCreatorRow, removeCreatorRow, saveCreatorToDB, onCreatorClubChange, confirmSelection, generateRandomForCreator,
                addConfigPlayer, addConfigStaff, predefinedCategories, selectedCategory, onCategoryChange,
                isCreatorOpen, teamCreator, isSelectorOpen, selectorFilters, uniqueSeasons, uniqueClubs, filteredTeamsForSelector, selectedClubInCreator, isNewClubMode, availableClubsForCreator,
                dbStatusText, dbStatusClass, sortedHomeConfig, sortedGuestConfig, predefinedCompetitions, selectedCompetition, onCompetitionChange,
                isTimerModalOpen, timerModal, openTimerModal, saveTimer, updateTimerFromElapsed, updateTimerFromRemaining,
                secondarySelection, assignSecondaryTarget, formatSuspensionTime,
                hasSanction, countSanction, toggleSanction,
                isTimeoutModalOpen, timeoutCount, currentTimeoutTeam, closeTimeoutModal, cancelTimeout, sanctionedHome, sanctionedGuest,
                isPeriodEnded, isInBreak, formattedBreakTime, startBreak, startNextPeriod,
                statsHome, statsGuest, computeTableStats,
                playersWithSeriousSanctions, redCardModal, resolveRedCard,
                isReportComplete, isNoteModalOpen, noteType, noteText, noteTargetId, noteInputRef,
                openNoteModal, closeNoteModal, saveNote,
                
                // VARIABLES MANQUANTES QUE J'AI AJOUTÉES ICI
                selectedTeamDropdown,
                teamsForCurrentClub,
                onSeasonOrClubChange,
                onCreatorClubChange, 
                onTeamDropdownChange,
                prepareNewTeamForm,
                editingTeamId,

                closePeriodOverlay,
                // Canvas
                canvas_arb1, canvas_arb2, canvas_sec, canvas_chrono, startDrawing, draw, stopDrawing, clearSignature: clearSig
            };
        }
    };
