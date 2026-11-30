import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRerankAfterSession } from '../public/session-recommendation-rotation.js';

test('session Forex négative terminée normalement déclenche un nouveau scan, pas un trade', () => {
  assert.equal(shouldRerankAfterSession({sessionNet:-2,endReason:'SESSION_TRADE_LIMIT',engine:'forex'}), true);
});
test('session positive, arrêt manuel, protection financière ou Synthetic ne déclenchent pas de rotation', () => {
  assert.equal(shouldRerankAfterSession({sessionNet:1,endReason:'SESSION_TRADE_LIMIT',engine:'forex'}), false);
  assert.equal(shouldRerankAfterSession({sessionNet:-1,endReason:'SESSION_TRADE_LIMIT',engine:'forex',userStopped:true}), false);
  assert.equal(shouldRerankAfterSession({sessionNet:-1,endReason:'DAILY_LOSS_LIMIT',engine:'forex'}), false);
  assert.equal(shouldRerankAfterSession({sessionNet:-1,endReason:'SESSION_TRADE_LIMIT',engine:'synthetic'}), false);
  assert.equal(shouldRerankAfterSession({sessionNet:-1,endReason:'SESSION_TRADE_LIMIT',engine:'forex',accountingUncertain:true}), false);
});
