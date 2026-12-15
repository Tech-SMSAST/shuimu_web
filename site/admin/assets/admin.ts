/**
 * ============================================================================
 * 模块：管理页脚本（admin/assets/admin.ts）——轮播内容管理 + 管理员自助管理
 * 职责：① 登录门槛：启动时校验管理员令牌（GET /api/administrator/me），
 *         未登录/401 跳转管理员登录页；5xx 保留页面并提示（不误登出）。
 *       ② 轮播：GET /api/banners 加载，编辑后 PUT 保存（管理员 Cookie + CSRF）。
 *       ③ 账号：修改自己的口令、新建管理员、重置普通用户口令、管理员列表。
 * 说明：管理员会话在 HttpOnly Cookie；写请求由 authFetch 自动附加 X-CSRF-Token；
 *       不再把令牌写入 URL / localStorage。
 *       管理员登录态键 SMSK_ADMIN_AUTH 与 administrator.ts 一致。
 * 封装：IIFE，不向全局暴露符号。
 * ============================================================================
 */
(function (): void {

  /** BannersResponseBody —— GET /api/banners 响应体 */
  interface BannersResponseBody {
    slides: Partial<BannerSlide>[];
  }

  /** SaveResponseBody —— PUT /api/banners 成功响应体 */
  interface SaveResponseBody {
    count: number;
  }

  /** AdminAuth —— 管理员登录态（localStorage 键 SMSK_ADMIN_AUTH） */
  interface AdminAuth {
    account: string;
  }

  /** AdminListItem —— GET /api/administrator/accounts 单条 */
  interface AdminListItem {
    account: string;
    createdAt: string;
  }

  /** StatusKind —— 状态条文案类型（'' = 中性） */
  type StatusKind = '' | 'ok' | 'err';

  /** API 路径（基址由 infrastructure/api.ts 统一解析） */
  const API: string = '/api/banners';
  const ADMIN_API: string = '/api/administrator';

  function apiUrl(path: string): string {
    if (!SMSK.apiUrl || !SMSK.authFetch) {
      throw new Error('[admin] 依赖缺失：infrastructure/api.js 需先于 admin.js 加载');
    }
    return SMSK.apiUrl(path);
  }

  /** requiredEl —— 关键节点缺失即显式抛错 */
  function requiredEl(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) { throw new Error('[admin] 管理页关键节点缺失（#' + id + '）'); }
    return el;
  }

  /** optionalEl —— 可选节点（管理员工具区可能被裁剪） */
  function optionalEl<T extends HTMLElement>(id: string): T | null {
    return document.getElementById(id) as T | null;
  }

  const slidesBox = requiredEl('slides');
  const statusEl = requiredEl('status');
  const addBtn = requiredEl('add-slide');
  const saveBtn = requiredEl('save');

  /** setStatus —— 状态条文案 */
  function setStatus(kind: StatusKind, msg: string): void {
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
    statusEl.textContent = msg;
  }

  /** errMsg —— 未知异常转可读文案 */
  function errMsg(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
  }

  /** readAdminAuth —— 安全读取管理员登录态 */
  function readAdminAuth(): AdminAuth | null {
    try {
      const raw = localStorage.getItem('SMSK_ADMIN_AUTH');
      if (!raw) { return null; }
      const parsed = JSON.parse(raw) as Partial<AdminAuth>;
      if (typeof parsed.account !== 'string' || !parsed.account) { return null; }
      return { account: parsed.account };
    } catch (_e) {
      return null;
    }
  }

  /** gotoLogin —— 清除本地管理员态并跳转登录页 */
  function gotoLogin(): void {
    localStorage.removeItem('SMSK_ADMIN_AUTH');
    location.href = '../administrator/index.html';
  }

  /** readError —— 从非 2xx 响应中取出可读 message */
  function readError(r: Response): Promise<string> {
    return r.json().then(
      function (body: unknown): string {
        const message = (body as { message?: unknown }).message;
        return typeof message === 'string' ? message : 'HTTP ' + r.status;
      },
      function (): string { return 'HTTP ' + r.status; },
    );
  }

  /** handleAuthError —— 401/403 统一跳登录；其它错误返回 message */
  function handleAuthError(r: Response): Promise<never> | null {
    if (r.status === 401 || r.status === 403) {
      setStatus('err', '管理员登录已失效，即将跳转登录页……');
      window.setTimeout(gotoLogin, 1200);
      return Promise.reject(new Error('登录已失效'));
    }
    return null;
  }

  /** fieldOf —— 取表单卡内指定 data-k 的输入框 */
  function fieldOf(card: Element, k: string): HTMLInputElement {
    return card.querySelector('input[data-k="' + k + '"]') as HTMLInputElement;
  }

  /** buildCard —— 由一条数据构建一张表单卡 */
  function buildCard(s: Partial<BannerSlide>, i: number): HTMLElement {
    const card = document.createElement('div');
    card.className = 'slide-card';
    card.innerHTML =
      '<div class="no">第 ' + (i + 1) + ' 张</div>' +
      '<div class="field"><label>主办方（选填）</label><input data-k="organizer" value=""></div>' +
      '<div class="field"><label><b>标题（必填）</b></label><input data-k="title" value=""></div>' +
      '<div class="field"><label>介绍（选填）</label><input data-k="description" value=""></div>' +
      '<div class="link-row">' +
      '<div class="field"><label>跳转按钮文字（选填）</label><input data-k="linkLabel" value=""></div>' +
      '<div class="field"><label>跳转链接（选填，仅 http(s) 或站内相对路径）</label><input data-k="linkHref" value=""></div>' +
      '</div>' +
      '<div class="card-ops"><button class="btn ghost" type="button">删除本张</button></div>';
    fieldOf(card, 'organizer').value = s.organizer || '';
    fieldOf(card, 'title').value = s.title || '';
    fieldOf(card, 'description').value = s.description || '';
    fieldOf(card, 'linkLabel').value = (s.link && s.link.label) || '';
    fieldOf(card, 'linkHref').value = (s.link && s.link.href) || '';
    const delBtn = card.querySelector('.card-ops .btn');
    if (delBtn) {
      delBtn.addEventListener('click', function () {
        if (slidesBox.children.length <= 1) { setStatus('err', '至少保留一张'); return; }
        card.remove();
        renumber();
      });
    }
    return card;
  }

  /** renumber —— 删除后重排"第 N 张"编号 */
  function renumber(): void {
    Array.from(slidesBox.children).forEach(function (c, i) {
      const no = c.querySelector('.no');
      if (no) { no.textContent = '第 ' + (i + 1) + ' 张'; }
    });
  }

  /** collect —— 从表单收集为契约数据（空字段不进入对象） */
  function collect(): BannerSlide[] {
    return Array.from(slidesBox.children).map(function (c) {
      const get = function (k: string): string { return fieldOf(c, k).value.trim(); };
      let link: BannerLink | null = null;
      if (get('linkHref')) {
        link = { href: get('linkHref') };
        if (get('linkLabel')) { link.label = get('linkLabel'); }
      }
      const slide: BannerSlide = { title: get('title') };
      if (get('organizer')) { slide.organizer = get('organizer'); }
      if (get('description')) { slide.description = get('description'); }
      if (link) { slide.link = link; }
      return slide;
    });
  }

  /** loadAll —— 读取后端轮播数据并渲染（Bearer 令牌，不拼 query） */
  function loadAll(): void {
    const auth = readAdminAuth();
    if (!auth) { gotoLogin(); return; }
    SMSK.authFetch(apiUrl(API)).then(function (r: Response) {
      if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
      return r.json() as Promise<BannersResponseBody>;
    }).then(function (body: BannersResponseBody): void {
      slidesBox.innerHTML = '';
      body.slides.forEach(function (s, i) { slidesBox.appendChild(buildCard(s, i)); });
      setStatus('ok', '已加载 ' + body.slides.length + ' 张（当前线上内容）');
    }).catch(function (e: unknown) {
      slidesBox.innerHTML = '';
      slidesBox.appendChild(buildCard({ title: '' }, 0));
      setStatus('err', '轮播加载失败：' + errMsg(e));
    });
  }

  /** loadAdmins —— 管理员列表 */
  function loadAdmins(): void {
    const auth = readAdminAuth();
    const listEl = optionalEl<HTMLElement>('admin-list');
    if (!auth || !listEl) { return; }
    SMSK.authFetch(apiUrl(ADMIN_API + '/accounts'))
      .then(function (r: Response) {
        if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
        return r.json() as Promise<AdminListItem[]>;
      })
      .then(function (items: AdminListItem[]): void {
        listEl.textContent = items.map(function (it) { return it.account; }).join('、');
      })
      .catch(function (e: unknown): void {
        listEl.textContent = '加载失败：' + errMsg(e);
      });
  }

  /** bindAccountTools —— 改密 / 新建管理员 / 重置用户口令 */
  function bindAccountTools(): void {
    const pwdForm = optionalEl<HTMLFormElement>('admin-password-form');
    const pwdMsg = optionalEl<HTMLElement>('admin-password-msg');
    const oldPwd = optionalEl<HTMLInputElement>('admin-old-password');
    const newPwd = optionalEl<HTMLInputElement>('admin-new-password');
    if (pwdForm && pwdMsg && oldPwd && newPwd) {
      pwdForm.addEventListener('submit', function (ev: Event): void {
        ev.preventDefault();
        const auth = readAdminAuth();
        if (!auth) { gotoLogin(); return; }
        pwdMsg.textContent = '正在提交……';
        SMSK.authFetch(apiUrl(ADMIN_API + '/password'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldPassword: oldPwd.value, newPassword: newPwd.value }),
        }).then(function (r: Response) {
          if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
          pwdMsg.textContent = '口令已修改；其它设备上的会话已失效。';
          oldPwd.value = '';
          newPwd.value = '';
        }).catch(function (e: unknown): void {
          pwdMsg.textContent = '修改失败：' + errMsg(e);
        });
      });
    }

    const createForm = optionalEl<HTMLFormElement>('admin-create-form');
    const createMsg = optionalEl<HTMLElement>('admin-create-msg');
    const newAccount = optionalEl<HTMLInputElement>('admin-new-account');
    const newAccountPwd = optionalEl<HTMLInputElement>('admin-new-account-password');
    if (createForm && createMsg && newAccount && newAccountPwd) {
      createForm.addEventListener('submit', function (ev: Event): void {
        ev.preventDefault();
        const auth = readAdminAuth();
        if (!auth) { gotoLogin(); return; }
        createMsg.textContent = '正在创建……';
        SMSK.authFetch(apiUrl(ADMIN_API + '/accounts'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: newAccount.value.trim(), password: newAccountPwd.value }),
        }).then(function (r: Response) {
          if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
          createMsg.textContent = '已创建管理员：' + newAccount.value.trim();
          newAccount.value = '';
          newAccountPwd.value = '';
          loadAdmins();
        }).catch(function (e: unknown): void {
          createMsg.textContent = '创建失败：' + errMsg(e);
        });
      });
    }

    const resetForm = optionalEl<HTMLFormElement>('admin-reset-form');
    const resetMsg = optionalEl<HTMLElement>('admin-reset-msg');
    const resetAccount = optionalEl<HTMLInputElement>('reset-user-account');
    const resetPwd = optionalEl<HTMLInputElement>('reset-user-password');
    if (resetForm && resetMsg && resetAccount && resetPwd) {
      resetForm.addEventListener('submit', function (ev: Event): void {
        ev.preventDefault();
        const auth = readAdminAuth();
        if (!auth) { gotoLogin(); return; }
        resetMsg.textContent = '正在重置……';
        SMSK.authFetch(apiUrl(ADMIN_API + '/reset-user-password'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: resetAccount.value.trim(), newPassword: resetPwd.value }),
        }).then(function (r: Response) {
          if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
          resetMsg.textContent = '已重置用户口令：' + resetAccount.value.trim();
          resetAccount.value = '';
          resetPwd.value = '';
        }).catch(function (e: unknown): void {
          resetMsg.textContent = '重置失败：' + errMsg(e);
        });
      });
    }
  }

  /**
   * guardAdmin —— 登录门槛（启动入口）
   * 401/403 跳登录；5xx/网络异常保留页面（避免临时故障把管理员踢出）。
   */
  function guardAdmin(): void {
    // 登录态以 HttpOnly Cookie 为准：不依赖 localStorage 缓存，/me 成功后再取账号
    SMSK.authFetch(apiUrl(ADMIN_API + '/me')).then(function (r: Response): Promise<void> | void {
      if (r.status === 401 || r.status === 403) { gotoLogin(); return; }
      if (!r.ok) {
        setStatus('err', '管理员校验暂时失败（HTTP ' + r.status + '），可稍后刷新重试');
        return;
      }
      return r.json().then(function (body: unknown): void {
        const account = (body as { account?: unknown }).account;
        const name = typeof account === 'string' ? account : '';
        // 只缓存账号名；历史版本残留的令牌字段在此被覆盖清除
        localStorage.setItem('SMSK_ADMIN_AUTH', JSON.stringify({ account: name }));
        const accountEl = document.getElementById('admin-account');
        if (accountEl) { accountEl.textContent = '当前管理员：' + name; }
        const logoutEl = document.getElementById('admin-logout');
        if (logoutEl) {
          logoutEl.addEventListener('click', function (ev: Event): void {
            ev.preventDefault();
            SMSK.authFetch(apiUrl(ADMIN_API + '/signout'), { method: 'POST' })
              .then(function (): void { gotoLogin(); }, function (): void { gotoLogin(); });
          });
        }
        bindAccountTools();
        loadAll();
        loadAdmins();
      });
    }).catch(function (): void {
      setStatus('err', '无法连接后端，请确认服务已启动后刷新本页');
    });
  }

  addBtn.addEventListener('click', function () {
    if (slidesBox.children.length >= 8) { setStatus('err', '最多 8 张'); return; }
    slidesBox.appendChild(buildCard({ title: '' }, slidesBox.children.length));
    renumber();
  });

  saveBtn.addEventListener('click', function () {
    const slides = collect();
    if (slides.some(function (s) { return !s.title; })) {
      setStatus('err', '每张的标题都必填');
      return;
    }
    const auth = readAdminAuth();
    if (!auth) {
      setStatus('err', '管理员登录已失效，即将跳转登录页……');
      window.setTimeout(gotoLogin, 1200);
      return;
    }
    setStatus('', '正在保存……');
    SMSK.authFetch(apiUrl(API), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slides: slides }),
    }).then(function (r: Response): Promise<SaveResponseBody> | null {
      const authErr = handleAuthError(r);
      if (authErr) { return null; }
      if (!r.ok) {
        return readError(r).then(function (m): never { throw new Error(m); });
      }
      return r.json() as Promise<SaveResponseBody>;
    }).then(function (body: SaveResponseBody | null): void {
      if (!body) { return; }
      setStatus('ok', '已保存并发布（' + body.count + ' 张）——首页刷新即可看到');
    }).catch(function (e: unknown) {
      setStatus('err', '保存失败：' + errMsg(e));
    });
  });

  guardAdmin();
})();
