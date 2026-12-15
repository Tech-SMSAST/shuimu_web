import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'site/assets/js/infrastructure/errors.js',
  'site/assets/js/infrastructure/logger.js',
  'site/assets/js/infrastructure/api.js',
  'site/assets/js/services/nav-collapse.service.js',
  'site/index/assets/banner.service.js',
  'site/user/assets/auth.service.js',
  'site/index/data/banners.js',
];

/** 构造最小浏览器沙箱：只覆盖这些纯函数脚本加载期会触碰的 API */
function createSandbox() {
  const sandbox = {
    console,
    location: { protocol: 'http:', hostname: 'localhost', port: '8080', pathname: '/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    document: { querySelector: () => null, querySelectorAll: () => [] },
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of files) {
    const full = path.join(root, file);
    vm.runInContext(fs.readFileSync(full, 'utf-8'), sandbox, { filename: file });
  }
  return sandbox;
}

const SMSK = createSandbox().SMSK;

test('前端：nextIndex 环形索引', () => {
  assert.equal(SMSK.nextIndex(0, 3), 1);
  assert.equal(SMSK.nextIndex(2, 3), 0);
  assert.equal(SMSK.nextIndex(0, 1), 0);
  assert.equal(SMSK.nextIndex(0, 0), -1);
});

test('前端：validateBannerSlides 契约与安全链接', () => {
  assert.equal(SMSK.validateBannerSlides(SMSK.DATA_BANNERS), null);
  assert.equal(SMSK.validateBannerSlides([]), 'banners 须为非空数组');
  assert.equal(SMSK.validateBannerSlides([{ organizer: 'x' }]), 'banners[0].title 缺失或为空');
  assert.equal(
    SMSK.validateBannerSlides([{ title: 'x', link: { href: 'javascript:alert(1)' } }]),
    'banners[0].link.href 协议不安全（仅允许 http(s) 或站内路径）',
  );
});

test('前端：validateCredential 与后端同规则', () => {
  assert.equal(SMSK.validateCredential('user2026', 'tsinghua'), null);
  assert.equal(SMSK.validateCredential('abc', 'tsinghua'), '账号须为 4~30 位字母或数字');
  assert.equal(SMSK.validateCredential('水木user', 'tsinghua'), '账号须为 4~30 位字母或数字');
  assert.equal(SMSK.validateCredential('user2026', '12345'), '密码长度须为 6~64 位');
  assert.equal(SMSK.validateCredential('user2026', 'a'.repeat(65)), '密码长度须为 6~64 位');
});

test('前端：isSafeHref 与 API 基址解析', () => {
  assert.equal(SMSK.isSafeHref('../about/index.html'), true);
  assert.equal(SMSK.isSafeHref('javascript:alert(1)'), false);
  assert.equal(SMSK.apiUrl('/api/health'), 'http://localhost:3000/api/health');
});

/* ---------- 页面装配冒烟：在最小 DOM 沙箱中按 HTML 顺序加载脚本 ---------- */

function fakeEl() {
  return {
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: { setProperty() {}, removeProperty() {}, transition: '' },
    addEventListener() {},
    appendChild() {},
    insertBefore() {},
    remove() {},
    removeChild() {},
    setAttribute() {},
    getAttribute() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { bottom: 1 }; },
    children: [],
    textContent: '',
    className: '',
    value: '',
    hidden: false,
    disabled: false,
    href: '',
    src: '',
    tagName: 'DIV',
  };
}

function loadPage(scriptFiles, options = {}) {
  const storage = new Map();
  const sandbox = {
    console,
    Headers,
    Blob,
    URL,
    Promise,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    location: {
      protocol: 'http:', hostname: 'localhost', port: '8080',
      pathname: options.pathname || '/index/index.html',
      href: '', replace(url) { this.href = url; },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    scrollY: 0,
    scrollTo() {},
    requestAnimationFrame(cb) { cb(0); return 0; },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    fetch: () => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ slides: [{ title: '冒烟' }] }),
      blob: () => Promise.resolve(new Blob()),
    }),
    document: {
      readyState: 'complete',
      body: { getAttribute: () => options.page || 'index' },
      documentElement: fakeEl(),
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => fakeEl(),
      createElement: () => fakeEl(),
      addEventListener() {},
    },
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  vm.createContext(sandbox);
  for (const file of scriptFiles) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf-8'), sandbox, { filename: file });
  }
  return sandbox;
}

const BASE = [
  'site/assets/js/config/site.config.js',
  'site/assets/js/infrastructure/errors.js',
  'site/assets/js/infrastructure/dom.js',
  'site/assets/js/infrastructure/api.js',
  'site/assets/js/infrastructure/logger.js',
];

test('页面装配：首页脚本按顺序加载不抛错，app 句柄生成', async () => {
  const page = loadPage([
    ...BASE,
    'site/index/assets/banner.service.js',
    'site/assets/js/services/nav.service.js',
    'site/assets/js/services/backtop.service.js',
    'site/assets/js/services/reveal.service.js',
    'site/assets/js/services/nav-collapse.service.js',
    'site/index/data/banners.js',
    'site/assets/js/services/topbar.service.js',
    'site/user/assets/avatar.service.js',
    'site/user/assets/auth.service.js',
    'site/assets/js/main.js',
  ]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(page.SMSK.app, 'main.js 应挂载 window.SMSK.app');
  assert.equal(typeof page.SMSK.app.services.banner.start, 'function');
});

test('页面装配：登录/注册/管理员登录脚本加载不抛错', () => {
  for (const page of [
    ['site/user/signin.html', 'assets/signin.js'],
    ['site/user/signup.html', 'assets/signup.js'],
  ]) {
    const sandbox = loadPage([
      'site/assets/js/infrastructure/api.js',
      'site/user/assets/auth.service.js',
      `site/user/${page[1]}`,
    ], { pathname: page[0] });
    assert.ok(sandbox.SMSK.auth, 'auth 助手应挂载');
  }
  const admin = loadPage([
    'site/assets/js/infrastructure/api.js',
    'site/administrator/assets/administrator.js',
  ], { pathname: '/administrator/index.html' });
  assert.ok(admin.SMSK, '管理员页脚本应可加载');
});

test('authFetch：credentials=include，写方法自动带 CSRF，不发送 Bearer', async () => {
  const page = loadPage(BASE);
  let captured = null;
  page.fetch = (url, init) => {
    captured = { url, init };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
  };
  page.document.cookie = 'smsk_user_csrf=' + 'u'.repeat(64);
  await page.SMSK.authFetch('/api/user/profile', { method: 'PUT' });
  assert.equal(captured.init.credentials, 'include');
  assert.equal(new Headers(captured.init.headers).get('X-CSRF-Token'), 'u'.repeat(64));
  assert.equal(new Headers(captured.init.headers).get('Authorization'), null);

  await page.SMSK.authFetch('/api/user/me');
  assert.equal(new Headers(captured.init.headers).get('X-CSRF-Token'), null);

  page.document.cookie = 'smsk_admin_csrf=' + 'a'.repeat(64);
  await page.SMSK.authFetch('/api/banners', { method: 'PUT' });
  assert.equal(new Headers(captured.init.headers).get('X-CSRF-Token'), 'a'.repeat(64));
});
