/**
 * ============================================================================
 * 模块：启动入口 / 组装根（server/src/main.ts）
 * 职责：创建应用 → 安全响应头 → 全局 API 限流 → 校验管道 / 统一异常过滤器
 *       → 受控跨域（本地预览需要，生产同域）→ 监听端口。
 * 加载依赖：本文件是进程入口，其导入链即全部模块（app → api/*）。
 * Globals Used: process.env（经 config 层读取，本文件不直接触碰）。
 * ============================================================================
 */
import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NextFunction, Request, Response } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfig } from './config/configuration';
import { UnifiedExceptionFilter } from './common/unified-exception.filter';
import { RateLimitService } from './common/rate-limit.service';
import { isSameOriginRequest, isUnsafeMethod } from './common/request-auth';

/** GLOBAL_RATE_MAX / GLOBAL_RATE_WINDOW_MS —— 全局 API 粗粒度限流（每 IP） */
const GLOBAL_RATE_MAX = 3000;
const GLOBAL_RATE_WINDOW_MS = 60 * 1000;

/**
 * applySecurityHeaders —— 注册基础安全响应头（API 响应）
 * 说明：静态站点的 CSP/HSTS 由部署层 Nginx 负责；这里保护 API 响应。
 */
function applySecurityHeaders(app: NestExpressApplication): void {
  app.use((req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
}

/**
 * applyGlobalRateLimit —— 注册全局 API 频率限制（进程内固定窗口）
 * 说明：登录/注册另有更严格的账号维度限制（RateLimitService）。
 */
function applyGlobalRateLimit(app: NestExpressApplication, limiter: RateLimitService): void {
  app.use('/api', (req: Request, res: Response, next: NextFunction): void => {
    const key = 'api:' + (req.ip || 'unknown');
    if (limiter.allow(key, GLOBAL_RATE_MAX, GLOBAL_RATE_WINDOW_MS)) {
      next();
      return;
    }
    res.setHeader('Retry-After', '60');
    res.status(429).json({
      code: 429,
      message: '请求过于频繁，请稍后再试',
      timestamp: new Date().toISOString(),
      path: req.originalUrl,
    });
  });
}

/**
 * applyOriginGuard —— 写请求同源校验（防登录 CSRF / 跨站表单）
 * 说明：无 Origin 的脚本/服务端调用放行；Cookie 会话另有 X-CSRF-Token 校验。
 */
function applyOriginGuard(app: NestExpressApplication, config: ReturnType<typeof loadConfig>): void {
  app.use((req: Request, res: Response, next: NextFunction): void => {
    if (!isUnsafeMethod(req.method) ||
        isSameOriginRequest(req, config.corsOrigins, config.allowNullOrigin)) {
      next();
      return;
    }
    res.status(403).json({
      code: 403,
      message: '跨站请求已被拒绝',
      timestamp: new Date().toISOString(),
      path: req.originalUrl,
    });
  });
}

/**
 * bootstrap —— 应用启动入口
 * @throws 配置非法 / 端口占用等启动错误（不静默退出）
 */
async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);
  applySecurityHeaders(app);
  applyOriginGuard(app, config);
  applyGlobalRateLimit(app, app.get(RateLimitService));
  // 头像 base64 ≤1.4M 字符；1.6mb 足够且比原 2mb 收紧
  app.useBodyParser('json', { limit: '1.6mb' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new UnifiedExceptionFilter());
  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (origin === 'null') {
        callback(null, config.allowNullOrigin);
        return;
      }
      callback(null, config.corsOrigins.includes(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'If-None-Match'],
    maxAge: 600,
  });
  app.enableShutdownHooks();
  await app.listen(config.port);
  new Logger('Bootstrap').log(
    `后端已启动: http://localhost:${config.port} | 轮播数据: ${config.bannersFile}` +
      ` | 用户数据: ${config.userDataDir} | 管理员数据: ${config.adminDataDir}`,
  );
}

bootstrap().catch((err: unknown) => {
  new Logger('Bootstrap').error(
    '启动失败',
    err instanceof Error ? err.stack : String(err),
  );
  process.exitCode = 1;
});
