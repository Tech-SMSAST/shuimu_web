/**
 * ============================================================================
 * 模块：用户板块专属 / 登录态服务（user/assets/auth.service.ts）
 * 职责：全站页头登录态的存取与渲染——登录态由 HttpOnly Cookie 保存（前端只缓存账号名
 *       于 localStorage 键 SMSK_AUTH：{ account }，不再保存令牌）；启动时向后端 GET /api/user/me
 *       校验令牌（失效即清除并回落未登录视图），并把页头 .header-tools
 *       内的 .auth-area 在两种视图间切换：未登录=「登录/注册」链接；
 *       已登录=默认头像（首字母圆标，悬停提示"更改头像"）+ 用户名
 *       （悬停下拉：个人信息设置（跳 site/profile/）/粗分界线/退出登录，
 *       样式见 common/layout.css 页头用户菜单区块）。
 *       另暴露纯函数 validateCredential（账号/密码格式校验，前后端同规则）
 *       与 SMSK.auth 助手（signin/signup 页面脚本调用）。
 * 说明：本服务挂载于全部内容页（与公用脚本同载，先于 main.js 加载），
 *       admin 工具页不加载——main.ts 对未加载页降级为空实现。
 * 依赖：errors.ts / dom.ts / logger.ts（均需先于本文件加载）。
 * 类型：AuthState / AuthApi / ServiceLifecycle 见 assets/js/types.d.ts。
 * 挂载：window.SMSK.validateCredential（纯函数，供自测与表单页复用）、
 *       window.SMSK.createAuthService（工厂）、window.SMSK.auth（助手）
 * ============================================================================
 */
window.SMSK = window.SMSK || ({} as SMSKNamespace);

/** STORAGE_KEY —— localStorage 登录态键名（signin/signup 页与本文件共用） */
const STORAGE_KEY = 'SMSK_AUTH';

/** 账号格式契约（与后端 user.dto.ts 同规则，见 infrastructure/api.ts CONTRACTS） */
const ACCOUNT_PATTERN = SMSK.CONTRACTS.accountPattern;

/** API 路径：基址由 infrastructure/api.ts 统一解析（线上同域 / 本地 3000） */
const AUTH_API = '/api/user';

/** 依赖守卫：api.ts 必须先于本文件加载 */
if (!SMSK.apiUrl || !SMSK.authFetch) {
  throw new Error('[auth] 依赖缺失：infrastructure/api.js 需先于 auth.service.js 加载');
}

/**
 * validateCredential —— 账号/密码格式校验（纯函数，供自测与 signin/signup 复用）
 * 输入：account 账号原文；password 密码原文
 * 返回：null 表示合法；否则为可直接展示的中文错误文案
 */
function validateCredential(account: string, password: string): string | null {
  if (!ACCOUNT_PATTERN.test(account)) {
    return '账号须为 4~30 位字母或数字';
  }
  if (password.length < SMSK.CONTRACTS.passwordMin ||
      password.length > SMSK.CONTRACTS.passwordMax) {
    return '密码长度须为 ' + SMSK.CONTRACTS.passwordMin + '~' + SMSK.CONTRACTS.passwordMax + ' 位';
  }
  return null;
}

/** readAuth —— 内部辅助：安全读取 localStorage 登录态（损坏的存量数据视为未登录） */
function readAuth(): AuthState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) { return null; }
    const parsed: unknown = JSON.parse(raw);
    const state = parsed as AuthState;
    if (typeof state.account !== 'string' || !state.account) { return null; }
    // 清理历史版本可能残留的 token 字段（新协议只保存账号名）
    if (typeof (parsed as { token?: unknown }).token === 'string') {
      writeAuth({ account: state.account });
    }
    return { account: state.account };
  } catch (_e) {
    return null;
  }
}

/** writeAuth / clearAuth —— 内部辅助：登录态写入与清除 */
function writeAuth(state: AuthState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
function clearAuth(): void {
  localStorage.removeItem(STORAGE_KEY);
}

/** escapeHtml —— 内部辅助：账号名插入 DOM 前转义（防 localStorage 被篡改后注入） */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, function (ch: string): string {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch;
  });
}

/**
 * createAuthService —— 登录态服务工厂（契约守卫层）
 * 输入：root 页头工具区节点（.header-tools）；logger 统一日志器
 * 返回：ServiceLifecycle；root 缺失时告警并返回空实现（不中断页面其余服务）
 */
function createAuthService(
  root: HTMLElement | null,
  logger: Logger
): ServiceLifecycle {
  if (!root) {
    logger.warn('auth', '页头工具区节点缺失（.header-tools），登录态渲染跳过');
    return { start: function () {}, destroy: function () {} };
  }
  return _createAuthController(root, logger);
}

/** _createAuthController —— 内部控制器（参数已经工厂守卫，非空确定） */
function _createAuthController(root: HTMLElement, logger: Logger): ServiceLifecycle {
  const unbinds: Unbind[] = [];
  let state: AuthState | null = readAuth();

  /** render —— 按当前登录态重绘 .auth-area（静态默认为未登录视图） */
  function render(): void {
    const area = root.querySelector('.auth-area');
    if (!area) {
      logger.warn('auth', '页头登录态容器缺失（.auth-area），跳过渲染');
      return;
    }
    if (state) {
      area.innerHTML =
        '<div class="header-user">' +
        '<span class="avatar-wrap">' +
        '<a class="user-avatar" href="#" data-act="change-avatar" title="更改头像">' +
        escapeHtml(state.account.charAt(0).toUpperCase()) + '</a>' +
        '<div class="avatar-menu">' +
        '<a href="#" data-act="change-avatar" title="上传新头像">更改头像</a>' +
        '</div>' +
        '</span>' +
        '<div class="user-name" tabindex="0">' +
        escapeHtml(state.account) +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6"/></svg>' +
        '<div class="user-menu">' +
        '<a href="../profile/index.html" title="维护头像、姓名、邮箱等资料">个人信息设置</a>' +
        '<a class="menu-logout" href="#" data-act="logout" title="退出登录">退出登录</a>' +
        '</div>' +
        '</div>' +
        '</div>';
    } else {
      area.innerHTML =
        '<a class="tool-btn" href="../user/signin.html" title="账号登录">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>' +
        '登录</a>' +
        '<a class="tool-btn" href="../user/signup.html" title="注册新账号">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5"/><path d="M19 8v6M16 11h6"/></svg>' +
        '注册</a>';
    }
  }

  /** doLogout —— 退出登录：通知后端删会话（失败不阻断本地清除）→ 清态 → 重绘 */
  function doLogout(): void {
    if (state) {
      SMSK.authFetch(AUTH_API + '/signout', { method: 'POST' })
        .catch(function () { /* 后端不可达时仍完成本地登出 */ });
    }
    clearAuth();
    state = null;
    render();
    logger.info('auth', '已退出登录');
  }

  /** loadAvatarIfPossible —— 渲染登录态后异步拉取头像替换默认字母（avatar.service 未加载则跳过） */
  function loadAvatarIfPossible(): void {
    if (!state || !SMSK.avatar) { return; }
    const avatarApi: AvatarApi = SMSK.avatar;
    avatarApi.load().then(function (url: string | null): void {
      if (url) { avatarApi.enhance(); }
    });
  }

  return {
    start: function (): void {
      // 菜单点击（事件委托）：退出登录执行登出；更改头像打开编辑器；其余占位入口仅阻止默认行为
      unbinds.push(SMSK.on(root, 'click', function (ev: Event): void {
        const target = ev.target as Element | null;
        const closest = target && target.closest ? target.closest.bind(target) : null;
        if (!closest) { return; }
        const logoutBtn = closest('[data-act="logout"]');
        if (logoutBtn) {
          ev.preventDefault();
          doLogout();
          return;
        }
        const changeAvatarBtn = closest('[data-act="change-avatar"]');
        if (changeAvatarBtn) {
          ev.preventDefault();
          if (SMSK.avatar) { SMSK.avatar.openEditor(); }
        }
      }));
      // 先按本地缓存渲染（减少闪烁），再以服务端 Cookie 会话为准恢复/失效
      render();
      SMSK.authFetch(AUTH_API + '/me')
        .then(function (r: Response): Promise<void> | void {
          if (r.status === 401 || r.status === 403) {
            clearAuth();
            state = null;
            logger.info('auth', '登录态已失效，自动清除');
            render();
            return;
          }
          if (!r.ok) {
            logger.warn('auth', '登录态校验暂时失败，保留本地登录态', { status: r.status });
            render();
            loadAvatarIfPossible();
            return;
          }
          return r.json().then(function (body: unknown): void {
            const account = (body as { account?: unknown }).account;
            if (typeof account === 'string' && account) {
              state = { account: account };
              writeAuth(state);
            }
            render();
            loadAvatarIfPossible();
          });
        })
        .catch(function (): void {
          render();
          loadAvatarIfPossible();
        });
    },
    destroy: function (): void {
      unbinds.forEach(function (unbind: Unbind): void { unbind(); });
      unbinds.length = 0;
    }
  };
}

/** SMSK.auth —— 登录态助手（signin/signup 页面脚本经此读写登录态） */
SMSK.auth = {
  isLoggedin: function (): boolean { return readAuth() !== null; },
  getAccount: function (): string { const s = readAuth(); return s ? s.account : ''; },
  save: function (next: AuthState): void {
    writeAuth(next);
  },
  logout: function (): void { clearAuth(); }
};

window.SMSK.validateCredential = validateCredential;
window.SMSK.createAuthService = createAuthService;
