/**
 * ============================================================================
 * 模块：公共层 / 控制器鉴权辅助（server/src/common/controller-auth.ts）
 * 职责：把"Cookie 来源的写请求必须携带正确 X-CSRF-Token"收敛为单点判断，
 *       供 user / administrator / banners 控制器复用。
 * 说明：Bearer 请求（脚本、测试、API 客户端）不会被浏览器自动携带，免 CSRF；
 *       Cookie 请求（浏览器）在 POST/PUT/DELETE 时必须带 CSRF 头。
 * ============================================================================
 */
import { ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import { csrfMatches, extractCsrfHeader, isUnsafeMethod } from './request-auth';

/**
 * assertCsrf —— Cookie 会话的写请求 CSRF 校验
 * @param req 请求（读取方法与 X-CSRF-Token）
 * @param fromCookie 令牌是否来自 Cookie（Bearer 为 false）
 * @param expected 服务端会话记录中的 CSRF 令牌
 * @throws ForbiddenException 校验失败
 */
export function assertCsrf(req: Request, fromCookie: boolean, expected: string): void {
  if (!fromCookie || !isUnsafeMethod(req.method)) {
    return;
  }
  if (!csrfMatches(extractCsrfHeader(req), expected)) {
    throw new ForbiddenException('CSRF 校验失败，请刷新页面后重试');
  }
}
