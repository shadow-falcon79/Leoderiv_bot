import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Deriv répond msg_type "history" à ticks_history style=ticks, et "candles" à style=candles.
// Attendre "ticks_history" provoquait un délai dépassé systématique (régression 1.9.12).
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('chaque requête ticks_history attend le msg_type renvoyé par Deriv', () => {
  const calls = [...app.matchAll(/\{\s*ticks_history:[^}]*\}\s*,\s*'([a-z_]+)'/g)];
  assert.ok(calls.length >= 5, 'appels ticks_history attendus dans app.js');
  for (const [full, expected] of calls) {
    const style = /style:\s*'(ticks|candles)'/.exec(full)?.[1];
    assert.ok(style, `style absent : ${full}`);
    assert.equal(expected, style === 'ticks' ? 'history' : 'candles', `msg_type attendu incorrect pour ${full}`);
  }
});

test('le routeur accepte history comme alias de ticks_history', () => {
  assert.match(app, /expectedType === 'ticks_history' && data\.msg_type === 'history'/);
});
