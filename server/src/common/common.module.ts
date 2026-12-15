/**
 * ============================================================================
 * 模块：公共层 / 全局公共模块（server/src/common/common.module.ts）
 * 职责：把限流器等横切服务做成全局单例，供各业务模块直接注入。
 * ============================================================================
 */
import { Global, Module } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';

/** CommonModule —— 公共横切服务（全局） */
@Global()
@Module({
  providers: [RateLimitService],
  exports: [RateLimitService],
})
export class CommonModule {}
