import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BannersFileRepository } from '../src/api/banners/banners.repository';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'shuimu-banners-'));
}

function seedFile(dir: string): string {
  const file = path.join(dir, 'seed.js');
  fs.writeFileSync(file, [
    'window.SMSK = window.SMSK || {};',
    'window.SMSK.DATA_BANNERS = [{"title":"种子","link":{"href":"../about/index.html"}}];',
  ].join('\n'));
  return file;
}

test('banners：首次 read 从 JS 种子迁移为 JSON，并落盘', () => {
  const dir = tmpDir();
  const dataFile = path.join(dir, 'runtime', 'banners.json');
  const repo = new BannersFileRepository(dataFile, seedFile(dir));
  const slides = repo.read();
  assert.equal(slides.length, 1);
  assert.equal(slides[0].title, '种子');
  assert.equal(fs.existsSync(dataFile), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(dataFile, 'utf-8')), slides);
});

test('banners：写入后可读回，损坏时回退 .bak', () => {
  const dir = tmpDir();
  const dataFile = path.join(dir, 'banners.json');
  const repo = new BannersFileRepository(dataFile, seedFile(dir));
  repo.read();
  repo.write([{ title: '第一版' }]);
  repo.write([{ title: '第二版' }]);
  assert.equal(repo.read()[0].title, '第二版');
  fs.writeFileSync(dataFile, '{ 损坏的 JSON');
  assert.equal(repo.read()[0].title, '第一版');
});

test('banners：无数据文件且种子缺失时抛错（不静默）', () => {
  const dir = tmpDir();
  const repo = new BannersFileRepository(
    path.join(dir, 'banners.json'),
    path.join(dir, 'missing.js'),
  );
  assert.throws(() => repo.read(), /种子文件不存在/);
});
