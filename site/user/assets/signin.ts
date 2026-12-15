/**
 * ============================================================================
 * 模块：用户板块页面脚本 / 账号登录表单（user/assets/signin.ts）
 * 职责：登录表单交互——前端格式预校验（复用 SMSK.validateCredential）→
 *       POST /api/user/signin → 成功经 SMSK.auth.save 写入登录态并跳回首页。
 * 说明：依赖同页已加载的 auth.service.js（SMSK.auth / SMSK.validateCredential），
 *       故本文件置于 main.js 之后加载；失败文案展示于卡片内 #msg。
 * 封装：IIFE——全站 .ts 同属一个编译程序（全局脚本），页面专属脚本
 *       不向全局暴露任何符号，避免与其他页面脚本重名。
 * 类型：AuthState 见 assets/js/types.d.ts。
 * ============================================================================
 */
(function (): void {

  /** SigninResponseBody —— POST /api/user/signin 成功响应体 */
  interface SigninResponseBody {
    success: boolean;
    account: string;
  }

  /** API 路径：基址由 infrastructure/api.ts 统一解析 */
  const API: string = SMSK.apiUrl('/api/user');

  /** requiredEl —— 内部辅助：按 id 取关键节点，缺失即显式抛错（不静默吞错） */
  function requiredEl(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) { throw new Error('[signin] 登录页关键节点缺失（#' + id + '）'); }
    return el;
  }

  /** authApi —— 登录态助手（auth.service.js 先于本文件加载；缺失即页面装配错误） */
  if (!SMSK.auth) {
    throw new Error('[signin] 依赖缺失：auth.service.js 需先于本文件加载（SMSK.auth 未挂载）');
  }
  const authApi: AuthApi = SMSK.auth;

  const form = requiredEl('auth-form') as HTMLFormElement;
  const accountInput = requiredEl('account') as HTMLInputElement;
  const passwordInput = requiredEl('password') as HTMLInputElement;
  const submitBtn = requiredEl('submit') as HTMLButtonElement;
  const msgEl = requiredEl('msg');

  /** showMsg —— 内部辅助：错误条展示（后端 401 文案或本地预校验文案） */
  function showMsg(text: string): void {
    msgEl.textContent = text;
    msgEl.className = 'auth-msg err';
    msgEl.hidden = false;
  }

  /** errMsg —— 内部辅助：未知异常转可读文案（catch 参数按 unknown 处理） */
  function errMsg(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
  }

  form.addEventListener('submit', function (ev: Event): void {
    ev.preventDefault();
    const account = accountInput.value.trim();
    const password = passwordInput.value;
    const invalid = SMSK.validateCredential(account, password);
    if (invalid) { showMsg(invalid); return; }
    submitBtn.disabled = true;
    submitBtn.textContent = '正在登录……';
    fetch(API + '/signin', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: account, password: password })
    }).then(function (r: Response): Promise<SigninResponseBody> {
      if (!r.ok) {
        return r.json().then(
          function (e: { message?: string }): never {
            throw new Error((e && e.message) || ('HTTP ' + r.status));
          },
          function (): never { throw new Error('HTTP ' + r.status); },
        );
      }
      return r.json() as Promise<SigninResponseBody>;
    }).then(function (body: SigninResponseBody): void {
      authApi.save({ account: body.account });
      location.href = '../index/index.html';
    }).catch(function (e: unknown): void {
      showMsg('登录失败：' + errMsg(e));
      submitBtn.disabled = false;
      submitBtn.textContent = '登 录';
    });
  });
})();
