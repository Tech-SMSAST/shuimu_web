/**
 * ============================================================================
 * 模块：个人信息设置页脚本（profile/assets/profile.ts）
 * 职责：登录门槛 → 拉取本人资料回填 → 保存资料；头像区复用 SMSK.avatar；
 *       新增：修改口令、导出个人数据、注销账号（HttpOnly Cookie + CSRF 头）。
 * 说明：令牌在 HttpOnly Cookie，写请求由 authFetch 自动附加 X-CSRF-Token；401/403 失效时回登录页。
 * 封装：IIFE，不向全局暴露符号。
 * ============================================================================
 */
(function (): void {

  /** ProfileResponseBody —— GET /api/user/profile 响应体 */
  interface ProfileResponseBody {
    account: string;
    profile: { name: string; email: string; studentId: string; bio: string } | null;
  }

  /** ExportBody —— GET /api/user/export 响应体 */
  interface ExportBody {
    account: string;
    createdAt: string;
    profile: { name: string; email: string; studentId: string; bio: string } | null;
  }

  /** API 路径（基址由 infrastructure/api.ts 统一解析） */
  const API = '/api/user';

  /** EMAIL_PATTERN —— 前端预校验（与后端同规则：空串放行） */
  const EMAIL_PATTERN: RegExp = SMSK.CONTRACTS.emailPattern;

  if (!SMSK.apiUrl || !SMSK.authFetch) {
    throw new Error('[profile] 依赖缺失：infrastructure/api.js 需先于 profile.js 加载');
  }

  /** requiredEl —— 页面关键节点缺失即显式抛错 */
  function requiredEl<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) { throw new Error('[profile] 页面关键节点缺失（#' + id + '）'); }
    return el as T;
  }

  function optionalEl<T extends HTMLElement>(id: string): T | null {
    return document.getElementById(id) as T | null;
  }

  /** authApi —— 登录态助手 */
  if (!SMSK.auth) {
    throw new Error('[profile] 依赖缺失：auth.service.js 需先于本文件加载');
  }
  const authApi: AuthApi = SMSK.auth;

  // 登录态以 HttpOnly Cookie 为准：不依赖 localStorage 缓存，资料接口 401 即跳登录
  let account = '';

  const form = requiredEl<HTMLFormElement>('profile-form');
  const nameInput = requiredEl<HTMLInputElement>('f-name');
  const emailInput = requiredEl<HTMLInputElement>('f-email');
  const studentIdInput = requiredEl<HTMLInputElement>('f-studentId');
  const bioInput = requiredEl<HTMLTextAreaElement>('f-bio');
  const bioCount = requiredEl<HTMLElement>('bio-count');
  const msg = requiredEl<HTMLElement>('profile-msg');
  const saveBtn = requiredEl<HTMLButtonElement>('btn-save');
  const accountEl = requiredEl<HTMLElement>('profile-account');
  const sideSub = requiredEl<HTMLElement>('profile-side-sub');
  const letterEl = requiredEl<HTMLElement>('profile-avatar-letter');
  const imgEl = requiredEl<HTMLImageElement>('profile-avatar-img');

  /** loaded —— 已加载的服务端资料快照（重置的恢复基准） */
  let loaded: { name: string; email: string; studentId: string; bio: string } =
    { name: '', email: '', studentId: '', bio: '' };

  /** fillForm —— 按资料对象回填四个字段并刷新字数 */
  function fillForm(p: { name: string; email: string; studentId: string; bio: string }): void {
    nameInput.value = p.name;
    emailInput.value = p.email;
    studentIdInput.value = p.studentId;
    bioInput.value = p.bio;
    updateBioCount();
  }

  /** updateBioCount —— 简介字数实时展示 */
  function updateBioCount(): void {
    bioCount.textContent = bioInput.value.length + ' / 500';
  }

  /** showMsg —— 结果提示（ok 绿 / err 红），3.5s 后自动清空 */
  function showMsg(text: string, ok: boolean): void {
    msg.textContent = text;
    msg.className = 'form-msg' + (ok ? ' ok' : ' err');
    window.setTimeout(function (): void {
      if (msg.textContent === text) { msg.textContent = ''; msg.className = 'form-msg'; }
    }, 3500);
  }

  /** showInline —— 子表单提示 */
  function showInline(el: HTMLElement | null, text: string, ok: boolean): void {
    if (!el) { return; }
    el.textContent = text;
    el.className = 'form-msg' + (ok ? ' ok' : ' err');
  }

  /** readError —— 非 2xx → 可读 message */
  function readError(r: Response): Promise<string> {
    return r.json().then(
      function (body: unknown): string {
        const message = (body as { message?: unknown }).message;
        return typeof message === 'string' ? message : 'HTTP ' + r.status;
      },
      function (): string { return 'HTTP ' + r.status; },
    );
  }

  /** handleAuthExpired —— 401/403 清本地态并回登录页 */
  function handleAuthExpired(r: Response): boolean {
    if (r.status === 401 || r.status === 403) {
      authApi.logout();
      location.replace('../user/signin.html');
      return true;
    }
    return false;
  }

  /** loadAvatar —— 已上传头像贴大图，否则首字母兜底 */
  function loadAvatar(): void {
    letterEl.textContent = account.charAt(0).toUpperCase();
    const avatarApi: AvatarApi | undefined = SMSK.avatar;
    if (!avatarApi) { return; }
    avatarApi.load().then(function (objectUrl: string | null): void {
      if (objectUrl) {
        imgEl.src = objectUrl;
        imgEl.hidden = false;
        letterEl.hidden = true;
      }
    }).catch(function (): void { /* 拉取失败保持首字母兜底 */ });
  }

  /** openAvatarEditor —— 唤起圆形裁剪编辑器 */
  function openAvatarEditor(): void {
    if (SMSK.avatar) {
      SMSK.avatar.openEditor();
    } else {
      showMsg('头像服务未加载，请刷新页面重试', false);
    }
  }

  // ---- 拉取资料回填（Cookie 会话） ----
  SMSK.authFetch(API + '/profile')
    .then(function (res: Response): Promise<ProfileResponseBody> {
      if (handleAuthExpired(res)) { throw new Error('登录已失效'); }
      if (!res.ok) { return readError(res).then(function (m) { throw new Error(m); }); }
      return res.json();
    })
    .then(function (body: ProfileResponseBody): void {
      account = body.account;
      accountEl.textContent = account;
      if (body.profile) { loaded = body.profile; }
      fillForm(loaded);
      if (loaded.name) { sideSub.textContent = loaded.name; }
      loadAvatar();
    })
    .catch(function (e: unknown): void {
      if (e instanceof Error && e.message === '登录已失效') { return; }
      showMsg('资料加载失败：' + (e instanceof Error ? e.message : '网络异常'), false);
    });

  // ---- 简介字数；两处「更改头像」按钮 ----
  bioInput.addEventListener('input', updateBioCount);
  requiredEl<HTMLButtonElement>('btn-avatar').addEventListener('click', openAvatarEditor);
  requiredEl<HTMLButtonElement>('btn-avatar-camera').addEventListener('click', openAvatarEditor);

  // ---- 重置：恢复已加载的服务端值 ----
  requiredEl<HTMLButtonElement>('btn-reset').addEventListener('click', function (): void {
    fillForm(loaded);
    showMsg('已恢复上次保存的内容', true);
  });

  // ---- 保存资料 ----
  form.addEventListener('submit', function (ev: Event): void {
    ev.preventDefault();
    const name: string = nameInput.value.trim();
    const email: string = emailInput.value.trim();
    const studentId: string = studentIdInput.value.trim();
    const bio: string = bioInput.value.trim();
    if (name.length > 30) { showMsg('姓名不能超过 30 字', false); return; }
    if (email.length > 120) { showMsg('邮箱不能超过 120 字符', false); return; }
    if (email && !EMAIL_PATTERN.test(email)) { showMsg('邮箱格式不正确', false); return; }
    if (studentId.length > 20) { showMsg('学号不能超过 20 字符', false); return; }
    if (bio.length > 500) { showMsg('个人简介不能超过 500 字', false); return; }

    saveBtn.disabled = true;
    SMSK.authFetch(API + '/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, email: email, studentId: studentId, bio: bio }),
    }).then(function (res: Response): Promise<{ saved: boolean }> {
      if (handleAuthExpired(res)) { throw new Error('登录已失效'); }
      if (!res.ok) { return readError(res).then(function (m) { throw new Error(m); }); }
      return res.json();
    }).then(function (): void {
      loaded = { name: name, email: email, studentId: studentId, bio: bio };
      if (name) { sideSub.textContent = name; }
      showMsg('保存成功', true);
    }).catch(function (err: unknown): void {
      if (err instanceof Error && err.message === '登录已失效') { return; }
      showMsg('保存失败：' + (err instanceof Error ? err.message : '网络异常'), false);
    }).finally(function (): void {
      saveBtn.disabled = false;
    });
  });

  // ---- 修改口令 ----
  const pwdForm = optionalEl<HTMLFormElement>('password-form');
  const pwdMsg = optionalEl<HTMLElement>('password-msg');
  if (pwdForm) {
    pwdForm.addEventListener('submit', function (ev: Event): void {
      ev.preventDefault();
      const oldPwd = requiredEl<HTMLInputElement>('f-old-password').value;
      const newPwd = requiredEl<HTMLInputElement>('f-new-password').value;
      if (newPwd.length < 6 || newPwd.length > 64) {
        showInline(pwdMsg, '新密码长度须为 6~64 位', false);
        return;
      }
      showInline(pwdMsg, '正在提交……', true);
      SMSK.authFetch(API + '/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldPassword: oldPwd, newPassword: newPwd }),
      }).then(function (r: Response) {
        if (handleAuthExpired(r)) { return null; }
        if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
        return r.json() as Promise<{ success: boolean }>;
      }).then(function (body: { success: boolean } | null): void {
        if (!body) { return; }
        requiredEl<HTMLInputElement>('f-old-password').value = '';
        requiredEl<HTMLInputElement>('f-new-password').value = '';
        showInline(pwdMsg, '口令已修改；其它设备上的会话已失效。', true);
      }).catch(function (e: unknown): void {
        showInline(pwdMsg, '修改失败：' + (e instanceof Error ? e.message : '网络异常'), false);
      });
    });
  }

  // ---- 导出个人数据 ----
  const exportBtn = optionalEl<HTMLButtonElement>('btn-export');
  if (exportBtn) {
    exportBtn.addEventListener('click', function (): void {
      SMSK.authFetch(API + '/export')
        .then(function (r: Response) {
          if (handleAuthExpired(r)) { return null; }
          if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
          return r.json() as Promise<ExportBody>;
        })
        .then(function (body: ExportBody | null): void {
          if (!body) { return; }
          const blob = new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'shuimu-profile-' + body.account + '.json';
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(function (): void { URL.revokeObjectURL(url); }, 1000);
        })
        .catch(function (e: unknown): void {
          showMsg('导出失败：' + (e instanceof Error ? e.message : '网络异常'), false);
        });
    });
  }

  // ---- 注销账号（口令复核，成功后清本地态） ----
  const deleteBtn = optionalEl<HTMLButtonElement>('btn-delete');
  const deleteMsg = optionalEl<HTMLElement>('delete-msg');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', function (): void {
      const pwdInput = optionalEl<HTMLInputElement>('f-delete-password');
      const password = pwdInput ? pwdInput.value : '';
      if (!password) { showInline(deleteMsg, '请输入当前密码以确认注销', false); return; }
      if (!window.confirm('确定注销账号？账号、资料与头像将被删除且无法恢复。')) { return; }
      SMSK.authFetch(API + '/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password }),
      }).then(function (r: Response) {
        if (handleAuthExpired(r)) { return null; }
        if (!r.ok) { return readError(r).then(function (m) { throw new Error(m); }); }
        return r.json() as Promise<{ deleted: boolean }>;
      }).then(function (body: { deleted: boolean } | null): void {
        if (!body) { return; }
        authApi.logout();
        window.alert('账号已注销');
        location.replace('../index/index.html');
      }).catch(function (e: unknown): void {
        showInline(deleteMsg, '注销失败：' + (e instanceof Error ? e.message : '网络异常'), false);
      });
    });
  }
})();
