import { startedMatch, cloud, sleep } from './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { processAction, assignSecondaryTarget, undoLastAction, endMatch } from '../js/use-match-actions.js';

const { api, ctx, byNum } = await startedMatch();
const score = () => `${api.matchData.homeScore}-${api.matchData.guestScore}`;

test('le match démarre avec un identifiant généré et la date locale', () => {
  assert.equal(api.matchState.value, 'live'); assert.match(api.matchInfo.matchId, /^\d{8}-2030-[A-Z0-9]{4}$/);
});
test('« but encaissé » du gardien : le point va à l\'ADVERSAIRE', () => {
  api.selectActionTarget('home', byNum('home', 1)); processAction(ctx, 'CONCEDED');
  assignSecondaryTarget(ctx, byNum('guest', 10));
  assert.equal(score(), '0-1'); assert.equal(byNum('home', 1).stats.conceded, 1); assert.equal(byNum('guest', 1).stats.sanctions.length, 0);
});
test('un seul gardien adverse : aucune question « face à quel gardien ? »', () => {
  api.selectActionTarget('home', byNum('home', 2)); processAction(ctx, 'GOAL');
  assert.equal(api.secondarySelection.isOpen, false); assert.equal(score(), '1-1');
});
test('annuler défait score, stats et exclusion', () => {
  undoLastAction(ctx); assert.equal(score(), '0-1');
  api.selectActionTarget('home', byNum('home', 7)); processAction(ctx, '2MIN');
  assert.equal(byNum('home', 7).suspensionRemaining, 60);
  undoLastAction(ctx); assert.deepEqual([byNum('home', 7).suspensionRemaining, byNum('home', 7).stats.sanctions.length], [0, 0]);
});
test('3e exclusion = disqualification', () => {
  const p = byNum('home', 9);
  for (let i = 0; i < 3; i++) { api.selectActionTarget('home', p); processAction(ctx, '2MIN'); }
  assert.ok(p.stats.sanctions.includes('RED'));
});
test('fin de match : statut « signing » (non verrouillé) envoyé au cloud', async () => {
  endMatch(ctx); await sleep(30);
  assert.equal(api.matchState.value, 'post-match');
  assert.equal(cloud.get('matches/' + api.matchInfo.matchId).status, 'signing');
});
