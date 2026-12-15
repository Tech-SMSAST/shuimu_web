/**
 * ============================================================================
 * 模块：公共层 / 令牌、CSRF 与链接校验（server/src/common/request-auth.ts）
 * 职责：
 *   - 从 Authorization: Bearer 或 HttpOnly Cookie 提取会话令牌（Bearer 优先，
 *     便于脚本/测试与渐进迁移；浏览器侧只使用 Cookie）；
 *   - 读取 X-CSRF-Token 并做常数时间比较；
 *   - 判断写方法是否同源（Origin 校验，防登录 CSRF）；
 *   - 校验轮播跳转链接协议。
 * 依赖：express 类型；node:crypto（timingSafeEqual）；common/cookies（读 Cookie）。
 * ============================================================================
 */
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { readCookie } from './cookies';

/** TOKEN_PATTERN —— 仅允许服务端签发的字符集与长度（u./a. + 64 hex） */
const TOKEN_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{10,200}$/;

/** SAFE_METHODS —— 不需要 CSRF 校验的方法 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * extractBearerToken —— 提取 Bearer 令牌
 * @returns 合法令牌字符串；缺失或格式非法返回 undefined
 */
export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== 'string') {
    return undefined;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) {
    return undefined;
  }
  const token = match[1].trim();
  return TOKEN_PATTERN.test(token) ? token : undefined;
}

/** extractCookieToken —— 从指定 Cookie 读取令牌 */
export function extractCookieToken(req: Request, cookieName: string): string | undefined {
  const token = readCookie(req, cookieName);
  return token && TOKEN_PATTERN.test(token) ? token : undefined;
}

/**
 * extractSessionToken —— Bearer 优先，其次 HttpOnly Cookie
 * 返回：{ token, fromCookie }；两者都没有时 token 为 undefined
 */
export function extractSessionToken(
  req: Request,
  cookieName: string,
): { token?: string; fromCookie: boolean } {
  const bearer = extractBearerToken(req);
  if (bearer) {
    return { token: bearer, fromCookie: false };
  }
  return { token: extractCookieToken(req, cookieName), fromCookie: true };
}

/** isUnsafeMethod —— 是否写方法（需要 CSRF/Origin 校验） */
export function isUnsafeMethod(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/** extractCsrfHeader —— 读取 X-CSRF-Token 头（多值/非字符串视为缺失） */
export function extractCsrfHeader(req: Request): string | undefined {
  const value = req.headers['x-csrf-token'];
  if (typeof value !== 'string' || value.length < 16 || value.length > 200) {
    return undefined;
  }
  return value.trim();
}

/** csrfMatches —— 常数时间比较 CSRF 令牌（长度不同直接 false） */
export function csrfMatches(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * isSameOriginRequest —— 写请求的 Origin 校验
 * 规则：无 Origin（curl/服务端调用）放行；`null` 仅在显式允许时放行；
 *       白名单或与请求 Host 同源放行。
 */
export function isSameOriginRequest(
  req: Request,
  allowedOrigins: string[],
  allowNullOrigin: boolean,
): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    return true;
  }
  if (origin === 'null') {
    return allowNullOrigin;
  }
  if (allowedOrigins.includes(origin)) {
    return true;
  }
  const host = req.headers.host;
  if (!host) {
    return false;
  }
  const forwarded = req.headers['x-forwarded-proto'];
  const proto = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
    (req.secure ? 'https' : 'http');
  return origin === proto + '://' + host;
}

/**
 * isSafeHref —— 判断轮播跳转链接是否安全
 * 规则：相对路径（不含协议）放行；显式协议仅允许 http / https。
 */
export function isSafeHref(href: string): boolean {
  const value = href.trim();
  if (!value) {
    return false;
  }
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (!scheme) {
    return true;
  }
  const name = scheme[1].toLowerCase();
  return name === 'http' || name === 'https';
}
