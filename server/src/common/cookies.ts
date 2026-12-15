/**
 * ============================================================================
 * 模块：公共层 / Cookie 会话（server/src/common/cookies.ts）
 * 职责：HttpOnly 会话 Cookie + 可被前端读取的 CSRF Cookie 的名称、读写与清除。
 *       不引入 cookie-parser：读取请求头即可，响应使用 Express 的 res.cookie。
 * 安全约定：
 *   - 会话 Cookie：HttpOnly、SameSite=Strict、Path=/、生产环境 Secure；
 *   - CSRF Cookie：非 HttpOnly（供同源 JS 读取后放入 X-CSRF-Token 头），
 *     SameSite=Strict、Path=/；
 *   - 两者有效期与会话一致（7 天），登出时同时清除。
 * ============================================================================
 */
import { Request, Response } from 'express';

/** SESSION_TTL_SECONDS —— Cookie 与会话有效期（7 天） */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/** CookieNames —— 一套账号体系的 Cookie 名称 */
export interface CookieNames {
  session: string;
  csrf: string;
}

/** USER_COOKIE / ADMIN_COOKIE —— 两套账号体系互不覆盖 */
export const USER_COOKIE: CookieNames = {
  session: 'smsk_user_session',
  csrf: 'smsk_user_csrf',
};
export const ADMIN_COOKIE: CookieNames = {
  session: 'smsk_admin_session',
  csrf: 'smsk_admin_csrf',
};

/** readCookie —— 从 Cookie 请求头读取指定名称的值（不存在返回 undefined） */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (typeof header !== 'string' || !header) {
    return undefined;
  }
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) { continue; }
    const key = part.slice(0, index).trim();
    if (key !== name) { continue; }
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch (_e) {
      return value;
    }
  }
  return undefined;
}

/** isSecureRequest —— 判断当前请求是否 HTTPS（生产或反代转发） */
export function isSecureRequest(req: Request, isProduction: boolean): boolean {
  return isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';
}

/** setSessionCookies —— 登录成功后写入会话 + CSRF Cookie */
export function setSessionCookies(
  req: Request,
  res: Response,
  names: CookieNames,
  token: string,
  csrf: string,
  isProduction: boolean,
): void {
  const secure = isSecureRequest(req, isProduction);
  const base = { path: '/', sameSite: 'strict' as const, secure };
  res.cookie(names.session, token, {
    ...base,
    httpOnly: true,
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
  res.cookie(names.csrf, csrf, {
    ...base,
    httpOnly: false,
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
}

/** clearSessionCookies —— 登出/失效时清除两个 Cookie */
export function clearSessionCookies(
  req: Request,
  res: Response,
  names: CookieNames,
  isProduction: boolean,
): void {
  const secure = isSecureRequest(req, isProduction);
  const base = { path: '/', sameSite: 'strict' as const, secure };
  res.clearCookie(names.session, { ...base, httpOnly: true });
  res.clearCookie(names.csrf, { ...base, httpOnly: false });
}
