/**
 * ============================================================================
 * 模块：基础设施层 / API 访问（assets/js/infrastructure/api.ts）
 * 职责：全站唯一的 API 基址与鉴权请求封装。
 *       - 线上（Nginx 同域反代）：同域相对路径 /api/...；
 *       - 本地静态预览：http://localhost:3000（与后端开发端口一致）；
 *       - file://：同样指向 localhost:3000（后端非生产环境允许 Origin: null）。
 *       浏览器会话使用 HttpOnly + SameSite=Strict Cookie（JS 读不到令牌）；
 *       同源写请求自动带 X-CSRF-Token（从非 HttpOnly 的 CSRF Cookie 读取）。
 *       不再使用 localStorage 保存令牌，也不把令牌放进 URL / query。
 * 依赖：无（必须最先加载，供 auth/avatar/页面脚本使用）。
 * 挂载：window.SMSK.apiUrl / window.SMSK.authFetch
 * ============================================================================
 */
window.SMSK = window.SMSK || ({} as SMSKNamespace);

/** devApiBase —— 本地后端地址（与页面同主机名，保证 Cookie 同域；端口 3000） */
function devApiBase(): string {
  const host = location.hostname || 'localhost';
  return 'http://' + host + ':3000';
}

/**
 * resolveApiBase —— 判断当前页面应使用的 API 基址
 * 规则：
 *   - file:// → 本地后端；
 *   - http://localhost|127.0.0.1 且端口不是 3000 → 本地后端（静态预览）；
 *   - 其它（含 HTTPS 线上）→ 同域相对路径。
 * 不再依赖 location.pathname 是否包含 /site/（上一版在 8080 / Windows file://
 * 下会误判）。
 */
function resolveApiBase(): string {
  if (location.protocol === 'file:') {
    return devApiBase();
  }
  const host = location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' ||
    host === '[::1]';
  if (location.protocol === 'http:' && isLocal && location.port !== '3000') {
    return devApiBase();
  }
  return '';
}

/** apiUrl —— 拼接完整 API 地址（path 以 /api/ 开头） */
function apiUrl(path: string): string {
  return resolveApiBase() + path;
}

/** SAFE_METHODS —— 不需要 CSRF 头的方法 */
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/** readCookie —— 读取同源 Cookie（同名多条取第一条） */
function readCookie(name: string): string {
  const parts = (document.cookie || '').split(';');
  for (let i = 0; i < parts.length; i++) {
    const index = parts[i].indexOf('=');
    if (index < 0) { continue; }
    if (parts[i].slice(0, index).trim() === name) {
      try { return decodeURIComponent(parts[i].slice(index + 1).trim()); } catch (_e) { return ''; }
    }
  }
  return '';
}

/** csrfCookieFor —— 按 API 板块选择 CSRF Cookie 名（/api/banners 的管理写操作属管理员） */
function csrfCookieFor(path: string): string {
  const admin = path.indexOf('/api/administrator') === 0 || path.indexOf('/api/banners') === 0;
  return admin ? 'smsk_admin_csrf' : 'smsk_user_csrf';
}

/**
 * authFetch —— 同源 Cookie 会话请求
 * 自动 credentials: 'include'；写方法自动附加 X-CSRF-Token。
 * @param path /api/... 路径
 * @param init 额外 fetch 配置（headers/method/body 等）
 */
function authFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init && init.headers ? init.headers : undefined);
  const method = ((init && init.method) || 'GET').toUpperCase();
  if (SAFE_METHODS.indexOf(method) < 0) {
    const csrf = readCookie(csrfCookieFor(path));
    if (csrf) { headers.set('X-CSRF-Token', csrf); }
  }
  return fetch(apiUrl(path), Object.assign({}, init, { headers, credentials: 'include' }));
}

window.SMSK.apiUrl = apiUrl;
window.SMSK.authFetch = authFetch;

/**
 * CONTRACTS —— 前后端共用的账号/口令/邮箱规则（与 server/src/common/contracts.ts 对齐）
 * 前端表单、资料页与自测统一从这里取值，避免多处复制后漂移。
 */
const CONTRACTS = {
  accountPattern: /^[A-Za-z0-9]{4,30}$/,
  passwordMin: 6,
  passwordMax: 64,
  emailPattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
} as const;

window.SMSK.CONTRACTS = CONTRACTS;

/**
 * isSafeHref —— 轮播跳转链接安全判定（与后端同规则）
 * 相对路径放行；显式协议仅允许 http / https；拒绝 javascript:/data: 等。
 */
function isSafeHref(href: string): boolean {
  const value = (href || '').trim();
  if (!value) { return false; }
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (!scheme) { return true; }
  const name = scheme[1].toLowerCase();
  return name === 'http' || name === 'https';
}

window.SMSK.isSafeHref = isSafeHref;
