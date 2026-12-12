import './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { createActionEffects } from '../js/effects.js';

test('mkFx + revertEffects : tout ce qu\'une action modifie est annulé', () => {
  const p = { id: 5, stats: { goals: 0, shots: 0, sanctions: [] }, suspensionRemaining: 0 };
  const matchData = { homeScore: 0, guestScore: 0 };
  const teams = { home: { players: [p], staff: [], timeouts: 0, timeoutsInHalf: 0 }, guest: { players: [], staff: [], timeouts: 0, timeoutsInHalf: 0 } };
  const { mkFx, revertEffects } = createActionEffects({ matchData, teams });
  const fx = mkFx();
  fx.score('home', 1); fx.stat(p, 'goals', 1); fx.sanction(p, '2min'); fx.suspend(p, 60); fx.timeout('home');
  assert.deepEqual([matchData.homeScore, p.stats.goals, p.suspensionRemaining, teams.home.timeouts], [1, 1, 60, 1]);
  revertEffects(fx.list);
  assert.deepEqual([matchData.homeScore, p.stats.goals, p.suspensionRemaining, teams.home.timeouts, p.stats.sanctions.length], [0, 0, 0, 0, 0]);
});
