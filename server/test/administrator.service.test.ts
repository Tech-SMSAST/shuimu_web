import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AdministratorFileRepository } from '../src/api/administrator/administrator.repository';
import { AdministratorService } from '../src/api/administrator/administrator.service';
import { RateLimitService } from '../src/common/rate-limit.service';

function makeService(): AdministratorService {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shuimu-admin-'));
  const repo = new AdministratorFileRepository(dir, 'initpass1', false);
  return new AdministratorService(repo, new RateLimitService());
}

test('管理员：用初始口令登录，改密后旧口令失效', async () => {
  const service = makeService();
  const login = await service.signin('admin', 'initpass1', '127.0.0.1');
  assert.ok(login.token.startsWith('a.'));
  await service.changePassword(login.token, 'initpass1', 'newpass123');
  await assert.rejects(
    () => service.signin('admin', 'initpass1', '127.0.0.1'),
    /管理员账号或密码错误/,
  );
  assert.ok((await service.signin('admin', 'newpass123', '127.0.0.1')).token);
});

test('管理员：新建管理员并出现在列表，可独立登录', async () => {
  const service = makeService();
  const { token } = await service.signin('admin', 'initpass1', '127.0.0.1');
  await service.createAdministrator(token, 'operator', 'opsecret1');
  const list = service.listAdministrators(token).map((it) => it.account).sort();
  assert.deepEqual(list, ['admin', 'operator']);
  assert.ok((await service.signin('operator', 'opsecret1', '127.0.0.1')).token);
  await assert.rejects(
    () => service.createAdministrator(token, 'operator', 'opsecret2'),
    /管理员账号已存在/,
  );
});

test('管理员：生产环境缺少初始口令时拒绝种子默认账号', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shuimu-admin-prod-'));
  assert.throws(
    () => new AdministratorFileRepository(dir, null, true),
    /ADMIN_INITIAL_PASSWORD/,
  );
});
