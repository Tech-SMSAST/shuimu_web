import test from 'node:test';
import assert from 'node:assert/strict';
import { burnPassword, hashPassword, newSalt, verifyPassword } from '../src/common/password';
import { isSafeHref } from '../src/common/request-auth';

test('password：加盐哈希可校验，错误口令失败', async () => {
  const salt = newSalt();
  const hash = await hashPassword('secret123', salt);
  assert.equal(await verifyPassword('secret123', salt, hash), true);
  assert.equal(await verifyPassword('secret124', salt, hash), false);
  const other = await hashPassword('secret123', newSalt());
  assert.notEqual(hash, other);
});

test('password：burnPassword 正常完成（用于防枚举）', async () => {
  await burnPassword('whatever');
});

test('isSafeHref：允许相对路径与 http(s)，拒绝可执行协议', () => {
  assert.equal(isSafeHref('../about/index.html'), true);
  assert.equal(isSafeHref('/admin/index.html'), true);
  assert.equal(isSafeHref('https://example.com/a'), true);
  assert.equal(isSafeHref('http://example.com'), true);
  assert.equal(isSafeHref('javascript:alert(1)'), false);
  assert.equal(isSafeHref('JaVaScRiPt:alert(1)'), false);
  assert.equal(isSafeHref('data:text/html,x'), false);
  assert.equal(isSafeHref('vbscript:msgbox'), false);
  assert.equal(isSafeHref('   '), false);
});

import { readCookie } from '../src/common/cookies';
import {
  csrfMatches, extractSessionToken, isSameOriginRequest,
} from '../src/common/request-auth';
import type { Request } from 'express';

const TOKEN = 'u.' + 'a'.repeat(64);

function fakeReq(headers: Record<string, string>): Request {
  return { headers, secure: false } as unknown as Request;
}

test('cookie：读取会话与 CSRF Cookie，Bearer 优先', () => {
  const req = fakeReq({ cookie: 'a=1; smsk_user_session=' + TOKEN + '; smsk_user_csrf=csrf123' });
  assert.equal(readCookie(req, 'smsk_user_session'), TOKEN);
  assert.equal(readCookie(req, 'smsk_user_csrf'), 'csrf123');
  assert.deepEqual(extractSessionToken(req, 'smsk_user_session'),
    { token: TOKEN, fromCookie: true });
  const bearer = fakeReq({ authorization: 'Bearer ' + TOKEN });
  assert.deepEqual(extractSessionToken(bearer, 'smsk_user_session'),
    { token: TOKEN, fromCookie: false });
});

test('csrf：常数时间比较，缺失/不一致均拒绝', () => {
  assert.equal(csrfMatches('abc123', 'abc123'), true);
  assert.equal(csrfMatches('abc123', 'abc124'), false);
  assert.equal(csrfMatches(undefined, 'abc123'), false);
  assert.equal(csrfMatches('abc123', ''), false);
});

test('同源校验：同 Host、白名单、null 与非白名单', () => {
  const same = fakeReq({ origin: 'https://example.edu', host: 'example.edu', 'x-forwarded-proto': 'https' });
  assert.equal(isSameOriginRequest(same, [], false), true);
  assert.equal(isSameOriginRequest(fakeReq({ origin: 'https://evil.test', host: 'example.edu' }), [], false), false);
  assert.equal(isSameOriginRequest(fakeReq({ origin: 'http://localhost:8080', host: 'localhost:3000' }),
    ['http://localhost:8080'], false), true);
  assert.equal(isSameOriginRequest(fakeReq({ origin: 'null' }), [], false), false);
  assert.equal(isSameOriginRequest(fakeReq({ origin: 'null' }), [], true), true);
  assert.equal(isSameOriginRequest(fakeReq({}), [], false), true);
});
