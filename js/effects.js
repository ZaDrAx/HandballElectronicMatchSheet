// Effets réversibles des actions de match : chaque action note ce qu'elle modifie, ce qui rend « Annuler » exact
export function createActionEffects({ matchData, teams }) {
const mkFx = () => {
                const list = [];
                return {
                    list,
                    score(team, d) { if (team === 'home') matchData.homeScore += d; else matchData.guestScore += d; list.push({ k: 'score', team, d }); },
                    stat(p, key, d = 1) { if (!p || !p.stats) return; p.stats[key] = (p.stats[key] || 0) + d; list.push({ k: 'stat', pid: p.id, key, d }); },
                    sanction(p, type) { p.stats.sanctions.push(type); list.push({ k: 'sanc', pid: p.id, type }); },
                    suspend(p, secs) { list.push({ k: 'susp', pid: p.id, prev: p.suspensionRemaining || 0 }); p.suspensionRemaining = secs; },
                    timeout(team) { teams[team].timeouts++; teams[team].timeoutsInHalf++; list.push({ k: 'tmo', team }); }
                };
            };
            const findPerson = (id) => [...teams.home.players, ...teams.home.staff, ...teams.guest.players, ...teams.guest.staff].find(x => x.id === id);
            const revertEffects = (list) => {
                [...(list || [])].reverse().forEach(e => {
                    if (e.k === 'score') {
                        if (e.team === 'home') matchData.homeScore = Math.max(0, matchData.homeScore - e.d);
                        else matchData.guestScore = Math.max(0, matchData.guestScore - e.d);
                    } else if (e.k === 'stat') {
                        const p = findPerson(e.pid); if (p && p.stats) p.stats[e.key] = Math.max(0, (p.stats[e.key] || 0) - e.d);
                    } else if (e.k === 'sanc') {
                        const p = findPerson(e.pid);
                        if (p) { const i = p.stats.sanctions.lastIndexOf(e.type); if (i > -1) p.stats.sanctions.splice(i, 1); }
                    } else if (e.k === 'susp') {
                        const p = findPerson(e.pid); if (p) p.suspensionRemaining = e.prev;
                    } else if (e.k === 'tmo') {
                        teams[e.team].timeouts = Math.max(0, teams[e.team].timeouts - 1);
                        teams[e.team].timeoutsInHalf = Math.max(0, teams[e.team].timeoutsInHalf - 1);
                    }
                });
            };
    return { mkFx, findPerson, revertEffects };
}
