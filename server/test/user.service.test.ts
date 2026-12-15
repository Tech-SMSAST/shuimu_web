import test from 'node:test';
import assert from 'node:assert/strict';
import { RateLimitService } from '../src/common/rate-limit.service';
import { UserFileRepository } from '../src/api/user/user.repository';
import { UserService } from '../src/api/user/user.service';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

function makeService(): { service: UserService; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shuimu-user-'));
  const repo = new UserFileRepository(dir);
  return { service: new UserService(repo, new RateLimitService()), dir };
}

test('用户：注册即登录，重复注册 409', async () => {
  const { service } = makeService();
  const result = await service.signup('user2026', 'secret123', '127.0.0.1');
  assert.equal(result.account, 'user2026');
  assert.ok(result.token.startsWith('u.'));
  assert.equal(service.requireSession(result.token).account, 'user2026');
  await assert.rejects(
    () => service.signup('user2026', 'secret123', '127.0.0.1'),
    /账号已被注册/,
  );
});

test('用户：登录成功/失败、登出后令牌失效', async () => {
  const { service } = makeService();
  await service.signup('user2026', 'secret123', '127.0.0.1');
  const token = (await service.signin('user2026', 'secret123', '127.0.0.1')).token;
  assert.equal(service.requireSession(token).account, 'user2026');
  await assert.rejects(
    () => service.signin('user2026', 'wrongpass', '127.0.0.1'),
    /账号或密码错误/,
  );
  service.signout(token);
  assert.throws(() => service.requireSession(token), /登录已失效/);
});

test('用户：改密后旧口令失效、新口令可用，并吊销其它会话', async () => {
  const { service } = makeService();
  const first = await service.signup('user2026', 'secret123', '127.0.0.1');
  const second = (await service.signin('user2026', 'secret123', '127.0.0.1')).token;
  await service.changePassword(first.token, 'secret123', 'nextpass1');
  assert.throws(() => service.requireSession(second), /登录已失效/);
  assert.equal(service.requireSession(first.token).account, 'user2026');
  await assert.rejects(
    () => service.signin('user2026', 'secret123', '127.0.0.1'),
    /账号或密码错误/,
  );
  assert.ok((await service.signin('user2026', 'nextpass1', '127.0.0.1')).token);
});

test('用户：资料保存/导出/注销完整闭环', async () => {
  const { service, dir } = makeService();
  const { token } = await service.signup('user2026', 'secret123', '127.0.0.1');
  service.saveProfile(token, {
    name: ' 水木同学 ', email: 'a@tsinghua.edu.cn', studentId: '2026001', bio: 'hi',
  });
  const exported = service.exportAccount(token);
  assert.equal(exported.profile?.name, '水木同学');
  assert.equal(exported.profile?.email, 'a@tsinghua.edu.cn');
  service.saveAvatar(token,
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC');
  assert.ok(service.getAvatar(token).etag.startsWith('"'));
  await service.deleteAccount(token, 'secret123');
  assert.equal(fs.existsSync(path.join(dir, 'accounts.json')), true);
  const accounts = JSON.parse(fs.readFileSync(path.join(dir, 'accounts.json'), 'utf-8'));
  assert.deepEqual(accounts.accounts, []);
});

test('用户：管理员重置口令后新口令可登录', async () => {
  const { service } = makeService();
  await service.signup('user2026', 'secret123', '127.0.0.1');
  await service.resetPasswordByAdmin('user2026', 'resetpass');
  assert.ok((await service.signin('user2026', 'resetpass', '127.0.0.1')).token);
});

test('用户：并发注册同名账号只成功一个，不同账号不互相覆盖', async () => {
  const { service } = makeService();
  const results = await Promise.allSettled([
    service.signup('raceuser', 'secret123', '10.0.0.1'),
    service.signup('raceuser', 'secret123', '10.0.0.2'),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const both = await Promise.all([
    service.signup('otheruser', 'secret123', '10.0.0.3'),
    service.signup('thirduser', 'secret123', '10.0.0.4'),
  ]);
  assert.equal(both.length, 2);
  // 同名并发注册只保留一条，且该账号可正常登录
  assert.ok((await service.signin('raceuser', 'secret123', '10.0.0.5')).token);
  assert.ok((await service.signin('otheruser', 'secret123', '10.0.0.6')).token);
  assert.ok((await service.signin('thirduser', 'secret123', '10.0.0.7')).token);
});
