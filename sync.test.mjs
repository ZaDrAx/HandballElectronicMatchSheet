import { startedMatch, cloud, store } from './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { buildSnapshot, saveToDB, loadBackup, refreshRestoreInfo } from '../js/use-sync.js';

const { api, ctx, byNum } = await startedMatch();

test('buildSnapshot : statut « live » pendant le match', () => assert.equal(buildSnapshot(ctx).status, 'live'));
test('saveToDB écrit le match dans Firestore (document complet) et en local', async () => {
  api.timer.seconds = 33; api.timer.period = 2; api.matchData.homeScore = 4;
  await saveToDB(ctx, true);
  const doc = cloud.get('matches/' + api.matchInfo.matchId);
  assert.equal(doc.status, 'live'); assert.equal(doc.matchData.homeScore, 4);
  assert.ok(store.get('fdme_v4_backup'));
});
test('loadBackup restaure chrono, période, score et met le chrono en pause', () => {
  api.timer.seconds = 0; api.timer.period = 1; api.matchData.homeScore = 0; api.timer.running = true;
  loadBackup(ctx);
  assert.deepEqual([api.timer.seconds, api.timer.period, api.matchData.homeScore, api.timer.running], [33, 2, 4, false]);
});
test('une ancienne sauvegarde (suspensionEnd, But_Encaisse) est migrée', () => {
  const s = JSON.parse(store.get('fdme_v4_backup'));
  s.timer = { seconds: 100, period: 2 }; s.teams.home.players[0].stats.sanctions.push('But_Encaisse');
  delete s.teams.home.players[4].suspensionRemaining; s.teams.home.players[4].suspensionEnd = 130;
  store.set('fdme_v4_backup', JSON.stringify(s)); loadBackup(ctx);
  assert.equal(byNum('home', 1).stats.sanctions.includes('But_Encaisse'), false);
  assert.equal(api.teams.home.players[4].suspensionRemaining, 30);
});
test('refreshRestoreInfo propose de reprendre un match en cours', () => {
  refreshRestoreInfo(ctx); assert.equal(api.hasSavedData.value, true); assert.equal(api.restoreLabel.value, 'Reprendre le match en cours');
});
