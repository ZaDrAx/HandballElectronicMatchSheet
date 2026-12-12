import './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { computeTableStats } from '../js/stats.js';

const shot = (shooterId, goalieId, result, seven = false, faced = true) => ({ shot: { shooterId, goalieId, result, seven, faced } });
const logs = [shot(1, 90, 'goal'), shot(1, 90, 'save'), shot(10, 90, 'goal'), shot(1, 90, 'goal', true), shot(1, null, 'miss', false, false)];

test('tireur : tirs de champ et 7 m comptés séparément, sans confusion #1 / #10', () => {
  const s1 = computeTableStats(logs, { id: 1 }), s10 = computeTableStats(logs, { id: 10 });
  assert.equal(s1.regShot, '1/3 (33%)'); assert.equal(s1.penShot, '1/1 (100%)');
  assert.equal(s10.regShot, '1/1 (100%)');
});
test('gardien : arrêts / tirs affrontés', () => {
  const g = computeTableStats(logs, { id: 90, isGoalie: true });
  assert.equal(g.regSave, '1/3 (33%)'); assert.equal(g.penSave, '0/1 (0%)'); assert.equal(g.hasStats, true);
});
test('joueur sans action : pas de statistiques', () => assert.equal(computeTableStats(logs, { id: 777 }).hasStats, false));
