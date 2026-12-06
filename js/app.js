// Application Vue : état du match, actions, chrono, sauvegarde (voir README.md pour la carte du code)
import { ref, reactive, computed, onMounted, watch, onUnmounted, nextTick,
         initializeApp, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
         doc, setDoc, getDoc, collection, addDoc, getDocs } from './vendor.js';
import { firebaseConfig } from './config/firebase-config.js';
import { localDateStr, withTimeout, hexToRgb } from './utils.js';
import { predefinedCategories, predefinedCompetitions } from './constants.js';
import { computeTableStats as computeStats } from './stats.js';
import { createActionEffects } from './effects.js';
import { generatePDFReport as buildPdfReport } from './pdf-report.js';

export const App = {
        setup() {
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
            let notificationTimeout;
            
            const showNotification = (msg, type = 'error') => {
                notification.message = msg;
                notification.type = type;
                notification.show = false; 
                
                setTimeout(() => { 
                    notification.show = true; 
                    clearTimeout(notificationTimeout); 
                    notificationTimeout = setTimeout(() => { notification.show = false; }, 7000); 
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
            let timeoutIntervalId = null;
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
            let db;
            let matchDocId = localStorage.getItem('fdme_match_id') || `match_${Date.now()}`;
            let syncError = false;      // dernière écriture cloud en erreur ou en attente
            let resetting = false;      // évite de réécrire la sauvegarde pendant une remise à zéro
            let protectBackup = false;  // une sauvegarde existante ne doit pas être écrasée par un écran vierge
            let breakEndMs = 0;
            let lastTickMs = Date.now();
            let cloudInFlight = false;
            let cloudDirty = false;

            const makeMatchId = () => {
                const d = (matchInfo.date || localDateStr()).replace(/-/g, '');
                const t = (matchInfo.time || '').replace(':', '');
                return `${d}-${t || 'XXXX'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
            };

            const setOnlineStatus = (isOnline) => {
                if (isOnline) {
                    if (syncError) return; // une erreur d'écriture reste affichée tant qu'une écriture n'a pas réussi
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
                    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
                } catch (e) {
                    console.warn('Cache hors ligne Firestore indisponible', e);
                    db = getFirestore(app);
                }
                checkInternetConnection();
                setInterval(checkInternetConnection, 5000);
            } catch (e) {
                console.log("Mode Hors Ligne forcé");
                setOnlineStatus(false);
            }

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
                    if(db) { 
                        // --- MODE ONLINE ---
                        if (editingTeamId.value) {
                            // MISE À JOUR
                            await setDoc(doc(db, 'teams', editingTeamId.value), teamData, { merge: true });
                            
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

                            const docRef = await addDoc(collection(db, 'teams'), teamData); 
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

            // FUNCTIONS
            const toggleTimer = () => {
                timer.running = !timer.running;
                if (timer.running) { isEditMode.value = false; lastTickMs = Date.now(); }
                saveToDB(true);
            };

            const addConfigPlayer = (t) => config[t+'Players'].push({id:Date.now(), number:'', isGoalie:false, isPresent:false, lastname:'', firstname:''});
            const addConfigStaff = (t) => config[t+'Staff'].push({id:Date.now(), role:'', lastname:'', firstname:'', isPresent:false});
            const removeListRaw = (listKey, idx) => config[listKey].splice(idx, 1);
            const formatLastname = (o) => o.lastname = (o.lastname||'').toUpperCase();
            const formatFirstname = (o) => o.firstname = (o.firstname||'').charAt(0).toUpperCase() + (o.firstname||'').slice(1);
            const countPresent = (list) => list.filter(p=>p.isPresent).length;
            
  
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

                if (protectBackup && !confirm("Une sauvegarde de match (en cours ou terminé) existe sur cet appareil.\nLa remplacer par ce nouveau match ?")) return;

                // Évite d'écraser sans le savoir un autre match portant le même identifiant
                if (db && navigator.onLine) {
                    try {
                        const ex = await withTimeout(getDoc(doc(db, 'matches', matchInfo.matchId)), 3000);
                        if (ex.exists() && localStorage.getItem('fdme_match_id') !== matchInfo.matchId) {
                            if (!confirm(`Un match « ${matchInfo.matchId} » existe déjà dans la base.\nL'écraser ?`)) return;
                        }
                    } catch (e) { /* hors ligne ou lecture refusée : on continue */ }
                }
                matchDocId = matchInfo.matchId;
                localStorage.setItem('fdme_match_id', matchDocId);
                protectBackup = false;

                // --- INITIALISATION DU MATCH ---
                const initP = (p) => ({ ...p, stats: {goals:0, shots:0, saves:0, conceded:0, sanctions:[]}, suspensionRemaining: 0, isPresent: true });
                
                teams.home.players = config.homePlayers.filter(isValid).map(initP);
                teams.guest.players = config.guestPlayers.filter(isValid).map(initP);
                
                teams.home.staff = config.homeStaff.filter(s => s.isPresent && s.role).map(s=>({...s, stats:{sanctions:[]}, suspensionRemaining:0}));
                teams.guest.staff = config.guestStaff.filter(s => s.isPresent && s.role).map(s=>({...s, stats:{sanctions:[]}, suspensionRemaining:0}));
                
                matchState.value = 'live';
                
                setTimeout(() => saveToDB(true), 100);
            };
            const toggleEditMode = () => {
                if(timer.running) return alert("Pausez le chrono pour éditer !");
                isEditMode.value = !isEditMode.value;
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

            const selectActionTarget = (team, t) => { pendingAction.teamKey = team; pendingAction.target = t; };
            const cancelSelection = () => { pendingAction.target = null; secondarySelection.isOpen = false; };
            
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
            const fullReset = () => {
                if (confirm("Effacer DÉFINITIVEMENT ce match (sauvegarde de cet appareil comprise) et recommencer à zéro ?\n\nAssurez-vous d'avoir exporté le PDF.")) {
                    resetting = true;
                    localStorage.removeItem('fdme_v4_backup');
                    localStorage.removeItem('fdme_match_id');
                    location.reload();
                }
            };
            const confirmReset = fullReset;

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
                if(timeoutIntervalId) clearInterval(timeoutIntervalId);
                timeoutIntervalId = setInterval(() => { if(timeoutCount.value > 0) timeoutCount.value--; else clearInterval(timeoutIntervalId); }, 1000);
            };

            const cancelTimeout = () => {
                const last = logs.value[logs.value.length - 1];
                if (currentTimeoutTeam.value && last && last.action === 'TEMPS MORT') undoLastAction();
                closeTimeoutModal();
            };

            const closeTimeoutModal = () => {
                isTimeoutModalOpen.value = false;
                if(timeoutIntervalId) clearInterval(timeoutIntervalId);
            };

            // --- FIN DE PÉRIODE & PAUSE ---
            const startBreak = () => {
                isInBreak.value = true;
                isPeriodEnded.value = false;
                breakSeconds.value = matchInfo.options.breakDuration * 60;
                breakEndMs = Date.now() + breakSeconds.value * 1000;
            };

            const startNextPeriod = () => {
                isInBreak.value = false;
                breakEndMs = 0;
                timer.seconds = 0;
                timer.period++;
                resetHalfTimeouts(timer.period);
            };

            const closePeriodOverlay = () => {
                isPeriodEnded.value = false;
                // Keep timer paused at the limit
            };

            // --- RESTAURATION (chrono, période, temps morts, exclusions, signatures...) ---
            const refreshRestoreInfo = () => {
                try {
                    const raw = localStorage.getItem('fdme_v4_backup');
                    if (!raw) { hasSavedData.value = false; protectBackup = false; return; }
                    const s = JSON.parse(raw);
                    hasSavedData.value = true;
                    protectBackup = (s.matchState === 'live' || s.matchState === 'post-match');
                    restoreLabel.value = s.matchState === 'live' ? 'Reprendre le match en cours'
                        : s.matchState === 'post-match' ? 'Rouvrir le dernier match terminé' : 'Restaurer la configuration';
                } catch (e) { hasSavedData.value = false; protectBackup = false; }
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
                    breakEndMs = f.breakEndMs || 0;
                    if (isInBreak.value && breakEndMs) breakSeconds.value = Math.max(0, Math.ceil((breakEndMs - Date.now()) / 1000));
                    matchState.value = s.matchState || 'config';
                    if (s.matchInfo && s.matchInfo.matchId) { matchDocId = s.matchInfo.matchId; localStorage.setItem('fdme_match_id', matchDocId); }
                    protectBackup = false;
                    syncCategorySelect(); syncCompetitionSelect();
                    showNotification("Match restauré. Le chrono est en pause.", 'success');
                } catch (e) { console.error(e); showNotification("❌ Restauration impossible"); }
            };

            const fetchSavedTeams = async () => { 
                if(db) { 
                    try { 
                        const s = await getDocs(collection(db, 'teams')); 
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
            
            // --- DRAWING CANVAS LOGIC ---
            const drawingState = reactive({ isDrawing: false, ctx: null, lastX: 0, lastY: 0, currentKey: null, moved: false });
            const canvas_arb1 = ref(null);
            const canvas_arb2 = ref(null);
            const canvas_sec = ref(null);
            const canvas_chrono = ref(null);
            
            const getCanvasRef = (key) => {
                if(key==='arb1') return canvas_arb1.value;
                if(key==='arb2') return canvas_arb2.value;
                if(key==='sec') return canvas_sec.value;
                if(key==='chrono') return canvas_chrono.value;
                return null;
            }
            
            const getPos = (e, canvas) => {
                const rect = canvas.getBoundingClientRect();
                let clientX = e.clientX;
                let clientY = e.clientY;
                if(e.touches && e.touches.length > 0) {
                    clientX = e.touches[0].clientX;
                    clientY = e.touches[0].clientY;
                }
                return {
                    x: clientX - rect.left,
                    y: clientY - rect.top
                };
            };
            
            const startDrawing = (e, key) => {
                // CORRECTION : On ne prend pas e.target (qui peut être la div), 
                // mais on va chercher le canvas précis via la Ref Vue.js
                const canvas = getCanvasRef(key);
                
                if(!canvas) return;
                
                // Resize internal if needed (Gestion de la taille réelle du pixel)
                if(canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
                    canvas.width = canvas.clientWidth;
                    canvas.height = canvas.clientHeight;
                    redrawSig(key);
                }
                
                const ctx = canvas.getContext('2d');
                ctx.strokeStyle = '#ffffff'; 
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                
                drawingState.isDrawing = true;
                drawingState.moved = false;
                drawingState.ctx = ctx;
                drawingState.currentKey = key;
                
                // On calcule la position par rapport au canvas récupéré
                const pos = getPos(e, canvas);
                drawingState.lastX = pos.x;
                drawingState.lastY = pos.y;
            };
            
            const draw = (e) => {
                // On vérifie qu'on a bien un contexte et une clé active
                if(!drawingState.isDrawing || !drawingState.ctx || !drawingState.currentKey) return;
                const canvas = getCanvasRef(drawingState.currentKey);
                if(!canvas) return;
                const pos = getPos(e, canvas);
                const ctx = drawingState.ctx;
                ctx.beginPath();
                ctx.moveTo(drawingState.lastX, drawingState.lastY);
                ctx.lineTo(pos.x, pos.y);
                ctx.stroke();
                if (Math.abs(pos.x - drawingState.lastX) + Math.abs(pos.y - drawingState.lastY) > 0) drawingState.moved = true;
                drawingState.lastX = pos.x;
                drawingState.lastY = pos.y;
            };

            // La signature est conservée sous forme d'image : elle survit au retour au match, au rechargement et alimente le PDF
            const stopDrawing = () => {
                if (drawingState.isDrawing && drawingState.currentKey && drawingState.moved) {
                    const c = getCanvasRef(drawingState.currentKey);
                    try { matchInfo.signatures[drawingState.currentKey] = c.toDataURL('image/png'); }
                    catch (e) { matchInfo.signatures[drawingState.currentKey] = 'signed'; }
                }
                drawingState.isDrawing = false;
                drawingState.ctx = null;
                drawingState.currentKey = null;
                drawingState.moved = false;
            };

            const clearSig = (key) => {
                const c = getCanvasRef(key);
                if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
                matchInfo.signatures[key] = null;
            };

            const redrawSig = (key) => {
                const c = getCanvasRef(key);
                const data = matchInfo.signatures[key];
                if (!c) return;
                if (typeof data === 'string' && data.startsWith('data:')) {
                    const img = new Image();
                    img.onload = () => c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                    img.src = data;
                } else if (data) {
                    matchInfo.signatures[key] = null; // ancien marqueur « signed » sans image : à refaire
                }
            };
            const restoreSignatures = () => {
                ['arb1', 'arb2', 'sec', 'chrono'].forEach(key => {
                    const c = getCanvasRef(key);
                    if (!c) return;
                    c.width = c.clientWidth; c.height = c.clientHeight;
                    redrawSig(key);
                });
            };

            const restoreLabel = ref('Restaurer');

            // Écran toujours allumé pendant le match (évite la veille de la tablette)
            let wakeLock = null;
            const requestWakeLock = async () => {
                try {
                    if ('wakeLock' in navigator && !wakeLock) {
                        wakeLock = await navigator.wakeLock.request('screen');
                        wakeLock.addEventListener('release', () => { wakeLock = null; });
                    }
                } catch (e) { /* non supporté */ }
            };

            // Horloge basée sur l'heure réelle : rattrape le temps perdu si l'onglet ou la tablette a été figé
            const tick = () => {
                const now = Date.now();
                if (timer.running) {
                    let d = Math.floor((now - lastTickMs) / 1000);
                    if (d >= 1) {
                        lastTickMs += d * 1000;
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
                if (isInBreak.value && breakEndMs) breakSeconds.value = Math.max(0, Math.ceil((breakEndMs - now) / 1000));
            };

            let mainIntervalId = null;
            onMounted(() => {
                refreshRestoreInfo();
                fetchSavedTeams();
                mainIntervalId = setInterval(tick, 250);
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
                if (mainIntervalId) clearInterval(mainIntervalId);
            });

            // --- SAUVEGARDE (locale à chaque changement, cloud pendant le match ET après) ---
            const buildSnapshot = () => ({
                matchData, config, teams, logs: logs.value,
                timer: { seconds: timer.seconds, period: timer.period, running: timer.running, lastTick: Date.now() },
                flags: { isPeriodEnded: isPeriodEnded.value, isInBreak: isInBreak.value, breakEndMs },
                matchState: matchState.value,
                matchInfo,
                status: matchState.value === 'post-match' ? 'finished' : 'live',
                lastUpdate: new Date().toISOString()
            });

            const saveToDB = async (force = false) => {
                if (resetting) return;
                // Tant que l'utilisateur n'a pas décidé de restaurer, on ne remplace pas une sauvegarde de match par un écran vierge
                if (matchState.value === 'config' && protectBackup) return;

                const snap = JSON.parse(JSON.stringify(buildSnapshot()));
                try { localStorage.setItem('fdme_v4_backup', JSON.stringify(snap)); }
                catch (e) { console.warn('Sauvegarde locale impossible', e); }

                if (!db || (matchState.value !== 'live' && matchState.value !== 'post-match')) return;
                if (cloudInFlight) { cloudDirty = true; return; }
                cloudInFlight = true;
                try {
                    // Écrasement complet (plus de fusion qui laissait des restes d'un autre match)
                    await withTimeout(setDoc(doc(db, "matches", matchInfo.matchId || matchDocId), snap), 10000);
                    syncError = false;
                    if (navigator.onLine && dbStatusText.value !== 'ONLINE') { dbStatusText.value = 'ONLINE'; dbStatusClass.value = 'bg-success'; }
                } catch (err) {
                    syncError = true;
                    if (err && err.message === 'timeout') {
                        dbStatusText.value = 'SYNC EN ATTENTE';
                    } else {
                        console.error("Erreur sync:", err);
                        dbStatusText.value = 'SYNC ERREUR' + (err && err.code ? ' · ' + err.code : '');
                    }
                    dbStatusClass.value = 'bg-warning text-dark';
                } finally {
                    cloudInFlight = false;
                    if (cloudDirty) { cloudDirty = false; scheduleSave(); }
                }
            };

            // Sauvegarde déclenchée par TOUT changement (score, sanctions, notes, rapports, signatures...), regroupée sur 1,5 s
            let saveDebounce = null;
            const scheduleSave = () => {
                if (saveDebounce) return;
                saveDebounce = setTimeout(() => { saveDebounce = null; saveToDB(true); }, 1500);
            };
            watch([matchData, config, teams, logs, matchInfo], scheduleSave, { deep: true });
            watch(() => [timer.period, timer.running, matchState.value, isPeriodEnded.value, isInBreak.value], scheduleSave);
            watch(() => timer.seconds, (v) => { if (v % 5 === 0) scheduleSave(); });

            // --- CALCUL DES STATS DÉTAILLÉES POUR LE TABLEAU HTML ---
            const computeTableStats = (player, teamKey) => computeStats(logs.value, player);

            // Fonction pour convertir HEX (#ffffff) en RGB [255,255,255] pour le PDF
            

           const generatePDFReport = () => buildPdfReport({ computeTableStats, logs, matchData, matchInfo, teams });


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
