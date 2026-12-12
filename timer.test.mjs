import { startedMatch } from './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { toggleTimer, cyclePeriod, startBreak, startNextPeriod, canTakeTimeout, triggerTimeout, cancelTimeout, tickSuspensions, formatSuspensionTime, getRemainingSuspension } from '../js/use-timer.js';

const { api, ctx, byNum } = await startedMatch();

test('formatSuspensionTime / getRemainingSuspension', () => {
  assert.equal(formatSuspensionTime(65), '1:05');
  assert.equal(getRemainingSuspension({ suspensionRemaining: -3 }), 0);
});
test('une exclusion survit au passage à la 2e période (secondes restantes)', () => {
  const p = byNum('home', 9); p.suspensionRemaining = 50;
  startBreak(ctx); startNextPeriod(ctx);
  assert.deepEqual([api.timer.period, api.timer.seconds, p.suspensionRemaining], [2, 0, 50]);
  tickSuspensions(ctx, 20); assert.equal(p.suspensionRemaining, 30);
});
test('temps mort : pris puis annulé, interdit en prolongation', () => {
  api.timer.period = 1;
  assert.ok(canTakeTimeout(ctx, 'guest'));
  triggerTimeout(ctx, 'guest'); assert.equal(api.teams.guest.timeouts, 1);
  cancelTimeout(ctx); assert.equal(api.teams.guest.timeouts, 0);
  api.timer.period = 3; assert.equal(canTakeTimeout(ctx, 'guest'), false);
});
test('cyclePeriod revient à 1 après la dernière période possible', () => {
  api.timer.period = 4; cyclePeriod(ctx); assert.equal(api.timer.period, 1);
});
test('toggleTimer démarre puis arrête le chrono', () => {
  api.timer.running = false; toggleTimer(ctx); assert.equal(api.timer.running, true);
  toggleTimer(ctx); assert.equal(api.timer.running, false);
});
