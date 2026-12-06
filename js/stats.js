// Statistiques d'un joueur calculées depuis le journal structuré (tirs, buts, arrêts, 7 m)
export function computeTableStats(logs, player) {
                // Calcul à partir d'identifiants structurés (plus de recherche de « #1 » dans du texte : #1 ne capte plus #10, #12...)
                const s = { fG: 0, fS: 0, pG: 0, pS: 0, fSv: 0, fF: 0, pSv: 0, pF: 0 };
                logs.forEach(l => {
                    const sh = l.shot;
                    if (!sh) return;
                    if (sh.shooterId === player.id) {
                        if (sh.seven) { s.pS++; if (sh.result === 'goal') s.pG++; }
                        else { s.fS++; if (sh.result === 'goal') s.fG++; }
                    }
                    if (player.isGoalie && sh.goalieId === player.id && sh.faced) {
                        if (sh.seven) { s.pF++; if (sh.result === 'save') s.pSv++; }
                        else { s.fF++; if (sh.result === 'save') s.fSv++; }
                    }
                });
                const format = (success, total) => {
                    const pct = total > 0 ? Math.round((success / total) * 100) : 0;
                    return `${success}/${total} (${pct}%)`;
                };
                return {
                    regShot: format(s.fG, s.fS),
                    penShot: format(s.pG, s.pS),
                    regSave: format(s.fSv, s.fF),
                    penSave: format(s.pSv, s.pF),
                    hasStats: (s.fS + s.pS + s.fF + s.pF) > 0
                };
            }
