import './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { localDateStr, hexToRgb, withTimeout } from '../js/utils.js';

test('localDateStr : date LOCALE (pas UTC), même tard le soir', () => {
  assert.equal(localDateStr(new Date(2026, 11, 6, 23, 30)), '2026-12-06');
  assert.equal(localDateStr(new Date(2026, 0, 5, 0, 5)), '2026-01-05');
});
test('hexToRgb convertit une couleur hexadécimale', () => assert.deepEqual([...hexToRgb('#00C1C1')], [0, 193, 193]));
test('withTimeout rejette si la promesse est trop lente', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timeout/);
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
});
