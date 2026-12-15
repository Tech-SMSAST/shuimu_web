/**
 * ============================================================================
 * 模块：健康检查（server/src/health.controller.ts）
 * 职责：GET /api/health 供容器编排与监控探活；不泄露任何敏感配置。
 * ============================================================================
 */
import { Controller, Get } from '@nestjs/common';

/** HealthBody —— 健康检查响应契约 */
export interface HealthBody {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

/** HealthController —— 进程级健康检查 */
@Controller('api/health')
export class HealthController {
  @Get()
  check(): HealthBody {
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
