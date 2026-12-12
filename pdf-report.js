// Génération du PDF officiel (jsPDF + autoTable, chargés en <script> global dans index.html)
import { hexToRgb } from './utils.js';
import { logoBase64 } from './assets/logo.js';

export async function generatePDFReport({ computeTableStats, logs, matchData, matchInfo, teams }) {
                try {
                    const { jsPDF } = window.jspdf;
                    const doc = new jsPDF();
                    
                    
                    // Thème de couleurs
                    const theme = { 
                        primary: [44, 62, 80], 
                        secondary: [149, 165, 166],
                        lightGray: [248, 249, 250],
                        textMain: [60, 60, 60],
                        textMuted: [150, 150, 150]
                    };
                    
                    const pageWidth = doc.internal.pageSize.width;
                    const pageHeight = doc.internal.pageSize.height;
                    const margin = 14;
                    const contentWidth = pageWidth - (margin * 2);

                    // --- 1. EN-TÊTE & PIED DE PAGE UNIVERSELS ---
                    const TOP = 35;
                    const drawHeaderAndFooter = (pageNum, totalPages) => {
                        // A. EN-TÊTE
                        doc.setFillColor(...theme.primary); 
                        doc.rect(0, 0, pageWidth, 30, 'F');
                        
                        // NOUVEAU CODE (GARDE LES PROPORTIONS)
                        if (logoBase64) {
                        try {
                            const imgProps = doc.getImageProperties(logoBase64);
                            
                            // Paramètres du bandeau
                            const headerHeight = 30;
                            
                            // Nouvelles dimensions max (plus grandes)
                            const maxWidth = 35;  // Plus large pour les logos horizontaux
                            const maxHeight = 26; // Plus haut (laisse 2mm de marge en haut/bas)
                            
                            // Calcul du ratio
                            let w = imgProps.width;
                            let h = imgProps.height;
                            const ratio = w / h;

                            // 1. Ajustement des dimensions (Fit to box)
                            // Si l'image est plus large que haute (Paysage)
                            if (ratio > 1) {
                                w = maxWidth;
                                h = w / ratio;
                                // Si après ajustement la hauteur dépasse, on réduit encore
                                if (h > maxHeight) {
                                    h = maxHeight;
                                    w = h * ratio;
                                }
                            } 
                            // Si l'image est plus haute que large (Portrait ou Carré)
                            else {
                                h = maxHeight;
                                w = h * ratio;
                                // Si après ajustement la largeur dépasse, on réduit encore
                                if (w > maxWidth) {
                                    w = maxWidth;
                                    h = w / ratio;
                                }
                            }

                            // 2. Calcul du centrage vertical
                            // Formule : (Hauteur_Bandeau - Hauteur_Image) / 2
                            const yPos = (headerHeight - h) / 2;

                            // Affichage (X fixé à 14 pour la marge gauche, Y calculé)
                            doc.addImage(logoBase64, 'PNG', 14, yPos, w, h, 'logo', 'FAST');
                            
                        } catch (e) {
                            console.error("Erreur logo", e);
                        }
                    }
                        
                        const textX = 60;
                        doc.setTextColor(255,255,255);
                        doc.setFontSize(22); doc.setFont("helvetica", "bold");
                        doc.text("FEUILLE DE MATCH", textX, 13, { align: 'left' });
                        
                        doc.setFontSize(10); doc.setFont("helvetica", "normal");
                        doc.text(`${matchInfo.competition||'COMPÉTITION'} - ${matchInfo.category||'CATÉGORIE'} - ID: ${matchInfo.matchId||'LIVE'}`.toUpperCase(), textX, 20, { align: 'left' });
                        
                        doc.setFontSize(9); doc.setTextColor(220, 220, 220);
                        doc.text(`${matchInfo.date} à ${matchInfo.time} | ${matchInfo.location||'Lieu non spécifié'}`, textX, 26, { align: 'left' });

                        // B. PIED DE PAGE
                                                const footerY = pageHeight - 10;
                        doc.setDrawColor(200); doc.line(margin, footerY - 5, pageWidth - margin, footerY - 5);
                        doc.setFontSize(8); doc.setTextColor(100);
                        doc.text(`ID: ${matchInfo.matchId || 'LIVE'} | Date: ${matchInfo.date} ${matchInfo.time}`, margin, footerY);
                        doc.text(`Page ${pageNum} / ${totalPages}`, pageWidth - margin, footerY, { align: 'right' });
                    };

                    let currentY = 35; // Démarrage sous le header

                    const checkY = (y, neededHeight) => {
                        if (y + neededHeight > pageHeight - 20) {
                            doc.addPage();
                            return TOP; 
                        }
                        return y;
                    };


// --- 2. SCOREBOARD (CORRIGÉ POUR NOMS LONGS) ---
                    
                    // Fond global du scoreboard
                    doc.setFillColor(245, 245, 245);
                    doc.setDrawColor(220);
                    // On agrandit un peu la hauteur du bandeau (35 -> 40) pour laisser la place à 2 lignes de texte
                    const bandeauHeight = 40; 
                    doc.roundedRect(margin, currentY, contentWidth, bandeauHeight, 2, 2, 'FD');

                    const scoreCenterY = currentY + (bandeauHeight / 2); // Centre vertical du bandeau

                    // Configuration du texte des équipes
                    doc.setFontSize(14); 
                    doc.setFont("helvetica", "bold");
                    
                    // Largeur max autorisée pour un nom d'équipe (pour ne pas toucher le score central)
                    // (Largeur Page / 2) - (Marge Page) - (Moitié Boite Score) - (Marge Sécurité)
                    const teamMaxWidth = (contentWidth / 2) - 25 - 5; 

                    // --- ÉQUIPE DOMICILE (Gauche) ---
                    doc.setTextColor(...hexToRgb(matchData.homeColor));
                    const homeName = matchData.homeName.toUpperCase();
                    // Découpe le texte si trop long
                    const homeLines = doc.splitTextToSize(homeName, teamMaxWidth);
                    // Calcule la position Y pour centrer le bloc de texte verticalement
                    // (Hauteur d'une ligne ~ 6 unités à cette taille)
                    const homeTextY = scoreCenterY - ((homeLines.length - 1) * 3); 
                    
                    // On écrit à droite de la zone gauche (alignement vers le centre)
                    doc.text(homeLines, (pageWidth/2) - 30, homeTextY, { align: 'right' });

                    // --- ÉQUIPE VISITEUR (Droite) ---
                    doc.setTextColor(...hexToRgb(matchData.guestColor));
                    const guestName = matchData.guestName.toUpperCase();
                    const guestLines = doc.splitTextToSize(guestName, teamMaxWidth);
                    const guestTextY = scoreCenterY - ((guestLines.length - 1) * 3);
                    
                    // On écrit à gauche de la zone droite
                    doc.text(guestLines, (pageWidth/2) + 30, guestTextY, { align: 'left' });

                    // --- BOITE DE SCORE CENTRALE (Inchangée mais mieux centrée) ---
                    doc.setFillColor(30, 30, 30); // Fond noir
                    doc.roundedRect((pageWidth/2) - 22, scoreCenterY - 10, 44, 20, 3, 3, 'F');
                    
                    doc.setTextColor(255, 255, 255); 
                    doc.setFontSize(20); 
                    // Petit ajustement optique (+1) pour centrer verticalement la police
                    doc.text(`${matchData.homeScore} - ${matchData.guestScore}`, pageWidth/2, scoreCenterY + 2.5, { align: 'center' });

                    const nPer = matchInfo.options.periods || 2;
                    const halfLog = [...logs.value].reverse().find(l => (l.period || 1) <= Math.ceil(nPer / 2));
                    const halfScore = halfLog ? halfLog.score : '0-0';
                    doc.setFontSize(8); doc.setFont("helvetica", "normal"); doc.setTextColor(110);
                    doc.text(`Mi-temps : ${halfScore.replace('-', ' - ')}   |   Temps morts : ${teams.home.timeouts} - ${teams.guest.timeouts}`, pageWidth / 2, currentY + bandeauHeight - 3, { align: 'center' });

                    // On met à jour currentY pour la suite (bandeau + marge)
                    currentY += bandeauHeight + 10;

                    // --- 3. STATS ---
                    const getDetailedStats = (player, teamKey) => computeTableStats(player, teamKey); 

                    const tableStyles = {
                        theme: 'striped',
                        headStyles: { textColor: 255, fontStyle: 'bold', halign: 'center', minCellHeight: 10, valign: 'middle', lineWidth: 0 },
                        bodyStyles: { textColor: theme.textMain, minCellHeight: 9, valign: 'middle', cellPadding: 2 },
                        alternateRowStyles: { fillColor: theme.lightGray },
                        columnStyles: {
                            0: { fontStyle: 'bold', halign: 'center', cellWidth: 10, textColor: [80,80,80] }, 
                            1: { cellWidth: 'auto', fontStyle: 'bold' }, 
                            2: { halign: 'center', fontSize: 9 }, 
                            3: { halign: 'center', fontSize: 9, textColor: theme.textMuted }, 
                            4: { halign: 'center', fontSize: 9, fontStyle: 'bold', textColor: [0, 100, 200] }, 
                            5: { halign: 'center', fontSize: 9, textColor: [200, 150, 0] }, 
                            6: { halign: 'right', cellWidth: 35, fontSize: 8, textColor: [200, 50, 50] } 
                        },
                        margin: { top: TOP, bottom: 20, left: margin, right: margin }
                    };

                    // Officiels d'équipe (staff) et leurs sanctions
                    const staffTable = (key, color, y) => {
                        const list = teams[key].staff || [];
                        if (!list.length) return y;
                        y = checkY(y, 30);
                        doc.autoTable({
                            startY: y,
                            margin: { top: TOP, bottom: 20, left: margin, right: margin },
                            head: [['Rôle', "Officiel d'équipe", 'Sanctions']],
                            body: list.map(s => [s.role || '', `${s.lastname || ''} ${s.firstname || ''}`.trim(),
                                (s.stats.sanctions || []).map(x => x==='YELLOW'?'J':x==='2min'?"2'":x==='RED'?'R':x==='BLUE'?'B':'').filter(Boolean).join(' ')]),
                            theme: 'striped',
                            headStyles: { fillColor: hexToRgb(color), textColor: 255, halign: 'center' },
                            bodyStyles: { fontSize: 9, textColor: theme.textMain },
                            columnStyles: { 0: { cellWidth: 20, halign: 'center', fontStyle: 'bold' }, 2: { cellWidth: 35, halign: 'right', textColor: [200, 50, 50] } }
                        });
                        return doc.lastAutoTable.finalY;
                    };

                    // Table Domicile
                    doc.setFontSize(12); doc.setFont("helvetica", "bold");
                    doc.setTextColor(...hexToRgb(matchData.homeColor));
                    doc.setFillColor(...hexToRgb(matchData.homeColor)); doc.rect(margin, currentY-4, 4, 4, 'F');
                    doc.text(matchData.homeName.toUpperCase(), margin + 6, currentY);
                    
                    const homeBody = teams.home.players.map(p => {
                        const s = getDetailedStats(p, 'home');
                        const sanc = (p.stats.sanctions || []).map(x => x==='YELLOW'?'J':x==='2min'?"2'":x==='RED'?'R':x==='BLUE'?'B':'').join(' ');
                        const nameDisplay = `${p.lastname} ${p.firstname}${p.isGoalie ? ' (GB)' : ''}`;
                        
                        return [p.number, nameDisplay, s.regShot, s.penShot, p.isGoalie?s.regSave:'-', p.isGoalie?s.penSave:'-', sanc];
                    });

                    doc.autoTable({ startY: currentY + 3, head: [['#', 'Joueur', 'Tirs', '7m', 'Arrêts', '7m Arr', 'Sanctions']], body: homeBody, ...tableStyles, headStyles: { ...tableStyles.headStyles, fillColor: hexToRgb(matchData.homeColor) } });
                    currentY = staffTable('home', matchData.homeColor, doc.lastAutoTable.finalY + 8) + 12;

                    // Table Visiteur
                    currentY = checkY(currentY, 60);
                    doc.setFontSize(12); doc.setTextColor(...hexToRgb(matchData.guestColor));
                    doc.setFillColor(...hexToRgb(matchData.guestColor)); doc.rect(margin, currentY-4, 4, 4, 'F');
                    doc.text(matchData.guestName.toUpperCase(), margin + 6, currentY);

                    const guestBody = teams.guest.players.map(p => {
                        const s = getDetailedStats(p, 'guest');
                        const sanc = (p.stats.sanctions || []).map(x => x==='YELLOW'?'J':x==='2min'?"2'":x==='RED'?'R':x==='BLUE'?'B':'').join(' ');
                        const nameDisplay = `${p.lastname} ${p.firstname}${p.isGoalie ? ' (GB)' : ''}`;

                        return [p.number, nameDisplay, s.regShot, s.penShot, p.isGoalie?s.regSave:'-', p.isGoalie?s.penSave:'-', sanc];
                    });

                    doc.autoTable({ startY: currentY + 3, head: [['#', 'Joueur', 'Tirs', '7m', 'Arrêts', '7m Arr', 'Sanctions']], body: guestBody, ...tableStyles, headStyles: { ...tableStyles.headStyles, fillColor: hexToRgb(matchData.guestColor) } });
                    currentY = staffTable('guest', matchData.guestColor, doc.lastAutoTable.finalY + 8) + 14;

                    // --- 4. RAPPORTS (CORRIGÉ & UNIFIÉ) ---
                    if (matchInfo.reports?.general || Object.keys(matchInfo.reports?.disciplinary || {}).length > 0) {
                        
                        // Paramètres de style
                        const boxPadding = 4;
                        const barWidth = 1.5;
                        const unifiedTextWidth = contentWidth - (boxPadding * 2) - barWidth - 2; 

                        // Saut de page si nécessaire pour le titre de section
                        currentY = checkY(currentY, 50);

                        // Titre de la section
                        doc.setFontSize(14); doc.setTextColor(0); doc.setFont("helvetica", "bold");
                        doc.text("RAPPORTS OFFICIELS", margin, currentY);
                        currentY += 8;

                        // A. GÉNÉRAL
                        const genText = matchInfo.reports.general || "Aucune observation particulière.";
                        
                        // --- CORRECTIF ICI : On définit la police du corps AVANT de calculer les lignes ---
                        doc.setFontSize(10); 
                        doc.setFont("helvetica", "normal");
                        // ---------------------------------------------------------------------------------

                        const genLines = doc.splitTextToSize(genText, unifiedTextWidth);
                        const genHeight = (genLines.length * 5) + (boxPadding * 2) + 6; 
                        
                        currentY = checkY(currentY, genHeight + 10);
                        
                        // Titre du bloc (On remet en gras/couleur pour le titre)
                        doc.setFontSize(10); doc.setTextColor(100); doc.setFont("helvetica", "bold");
                        doc.text("OBSERVATIONS GÉNÉRALES", margin, currentY);
                        currentY += 2;

                        // Boîte
                        doc.setDrawColor(100, 150, 200); doc.setFillColor(245, 250, 255);
                        doc.roundedRect(margin, currentY, contentWidth, genHeight, 2, 2, 'FD');
                        doc.setFillColor(44, 62, 80); doc.rect(margin, currentY, barWidth, genHeight, 'F');
                        
                        // Texte (On remet en normal/couleur texte)
                        doc.setFontSize(10); doc.setTextColor(40); doc.setFont("helvetica", "normal");
                        doc.text(genLines, margin + barWidth + boxPadding, currentY + boxPadding + 4);
                        
                        currentY += genHeight + 8;

                        // B. DISCIPLINAIRE
                        const disciKeys = Object.keys(matchInfo.reports.disciplinary || {});
                        if (disciKeys.length > 0) {
                            let dText = "";
                            for(const [pid, text] of Object.entries(matchInfo.reports.disciplinary)) {
                                 const allP = [...teams.home.players, ...teams.home.staff, ...teams.guest.players, ...teams.guest.staff];
                                 const p = allP.find(x => x.id == pid);
                                 const pName = p ? `#${p.number||p.role} ${p.lastname}` : 'Inconnu';
                                 dText += `• ${pName} : ${text}\n\n`;
                            }
                            dText = dText.trim();
                            
                            // --- MÊME CORRECTIF ICI ---
                            doc.setFontSize(10); 
                            doc.setFont("helvetica", "normal");
                            // --------------------------

                            const dLines = doc.splitTextToSize(dText, unifiedTextWidth);
                            const dHeight = (dLines.length * 5) + (boxPadding * 2) + 6;

                            currentY = checkY(currentY, dHeight + 10);

                            // Titre du bloc
                            doc.setFontSize(10); doc.setTextColor(200, 50, 50); doc.setFont("helvetica", "bold");
                            doc.text("INCIDENTS DISCIPLINAIRES", margin, currentY);
                            currentY += 2;

                            // Boîte
                            doc.setDrawColor(200, 100, 100); doc.setFillColor(255, 248, 248);
                            doc.roundedRect(margin, currentY, contentWidth, dHeight, 2, 2, 'FD');
                            doc.setFillColor(200, 50, 50); doc.rect(margin, currentY, barWidth, dHeight, 'F');

                            // Texte
                            doc.setFontSize(10); doc.setTextColor(80, 0, 0); doc.setFont("helvetica", "normal");
                            doc.text(dLines, margin + barWidth + boxPadding, currentY + boxPadding + 4);
                            
                            currentY += dHeight + 10;
                        }
                    }

                    // --- 5. SIGNATURES ---
                    currentY = checkY(currentY, 40);
                    doc.setDrawColor(200); doc.setLineWidth(0.5); doc.line(margin, currentY, pageWidth-margin, currentY); 
                    currentY += 8;

                    doc.setFontSize(11); doc.setTextColor(40); doc.setFont("helvetica", "bold");
                    doc.text("SIGNATURES DES OFFICIELS", margin, currentY);
                    currentY += 5;

                    const sigW = 40; const sigH = 22; const gap = 6;
                    const signatureForPdf = (key) => new Promise((resolve) => {
                        const data = matchInfo.signatures && matchInfo.signatures[key];
                        if (typeof data !== 'string' || !data.startsWith('data:')) { resolve(null); return; }
                        const img = new Image();
                        img.onload = () => {
                            const c = document.createElement('canvas');
                            c.width = img.width; c.height = img.height;
                            const x = c.getContext('2d');
                            x.drawImage(img, 0, 0);
                            x.globalCompositeOperation = 'source-in'; // recolore tous les traits en noir en gardant la transparence
                            x.fillStyle = '#000000';
                            x.fillRect(0, 0, c.width, c.height);
                            resolve({ url: c.toDataURL('image/png'), w: img.width, h: img.height });
                        };
                        img.onerror = () => resolve(null);
                        img.src = data;
                    });
                    const sigs = [
                        {k:'arb1', l:"ARBITRE 1", n:matchInfo.officials.arb1},
                        {k:'arb2', l:"ARBITRE 2", n:matchInfo.officials.arb2},
                        {k:'sec', l:"SECRÉTAIRE", n:matchInfo.officials.sec},
                        {k:'chrono', l:"CHRONO", n:matchInfo.officials.chrono}
                    ];
                    const sigImgs = await Promise.all(sigs.map(s => signatureForPdf(s.k)));

                    sigs.forEach((s, i) => {
                        const bx = margin + (i * (sigW + gap));
                        doc.setDrawColor(180); doc.setFillColor(250);
                        doc.rect(bx, currentY, sigW, sigH, 'FD');

                        doc.setFontSize(6); doc.setTextColor(150); doc.text(s.l, bx+2, currentY+4);
                        doc.setFontSize(8); doc.setTextColor(0); doc.setFont("helvetica", "bold"); doc.text(s.n || "-", bx+2, currentY+8);

                        const im = sigImgs[i];
                        if (im) {
                            const boxW = sigW - 4, boxH = sigH - 12;
                            const r = Math.min(boxW / im.w, boxH / im.h);
                            const iw = im.w * r, ih = im.h * r;
                            try { doc.addImage(im.url, 'PNG', bx + 2 + (boxW - iw) / 2, currentY + 9 + (boxH - ih) / 2, iw, ih); } catch (e) {}
                        }
                    });

                    currentY += sigH + 15;

                    // --- 6. HISTORIQUE ---
                    doc.addPage();
                    currentY = 40;

                    doc.setFontSize(14); doc.setTextColor(...theme.primary); doc.setFont("helvetica", "bold");
                    doc.text("DÉROULEMENT DU MATCH", margin, currentY);
                    currentY += 5;

                    const periodLabel = (p) => !p ? '' : (p > nPer ? `PR${p - nPer}` : String(p));
                    const historyBody = logs.value.map(l => {
                        const teamName = l.team === 'home' ? matchData.homeName : matchData.guestName;
                        const actor = l.actorNumber ? `#${l.actorNumber} ${l.actorName}` : l.actorName || '';
                        return [periodLabel(l.period), l.timeStr, l.score, teamName, actor, l.action + (l.details ? ` (${l.details})` : '')];
                    });

                    doc.autoTable({
                        startY: currentY,
                        margin: { top: TOP, bottom: 20, left: margin, right: margin },
                        head: [['Pér.', 'Temps', 'Score', 'Équipe', 'Acteur', 'Action']],
                        body: historyBody,
                        theme: 'grid',
                        headStyles: { fillColor: [50, 50, 50], textColor: 255 },
                        alternateRowStyles: { fillColor: [245, 245, 245] },
                        columnStyles: {
                            0: { cellWidth: 12, halign: 'center', fontSize: 8 },
                            1: { fontStyle: 'bold', cellWidth: 15 },
                            2: { fontStyle: 'bold', cellWidth: 18, halign: 'center' },
                            3: { cellWidth: 36, fontSize: 8, textColor: 80 },
                            4: { cellWidth: 36, fontSize: 8, fontStyle: 'bold' },
                            5: { cellWidth: 'auto', fontSize: 8 }
                        }
                    });

                    // En-tête et pied de page sur TOUTES les pages, avec le total
                    const totalPages = doc.internal.getNumberOfPages();
                    for (let i = 1; i <= totalPages; i++) {
                        doc.setPage(i);
                        drawHeaderAndFooter(i, totalPages);
                    }

                    doc.save(`Match_${matchInfo.matchId || 'Live'}_Final.pdf`);
                } catch(e) { 
                    alert("Erreur PDF: " + e.message); 
                    console.error(e); 
                }
            }
