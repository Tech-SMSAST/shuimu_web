import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCK_AFTER_FAILURES, RateLimitService,
} from '../src/common/rate-limit.service';

test('固定窗口：超过上限拒绝，窗口滚动后恢复', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const limiter = new RateLimitService();
  for (let i = 0; i < 10; i++) {
    assert.equal(limiter.allow('k', 10, 1000), true);
  }
  assert.equal(limiter.allow('k', 10, 1000), false);
  t.mock.timers.tick(1001);
  assert.equal(limiter.allow('k', 10, 1000), true);
});

test('登录失败达到阈值后锁定，并在解锁后恢复', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const limiter = new RateLimitService();
  for (let i = 0; i < LOCK_AFTER_FAILURES; i++) {
    limiter.recordFailure('login:admin');
  }
  assert.throws(() => limiter.assertLoginAllowed('login:admin', '1.2.3.4'), /尝试次数过多/);
  t.mock.timers.tick(16 * 60 * 1000);
  assert.doesNotThrow(() => limiter.assertLoginAllowed('login:admin', '1.2.3.4'));
});
