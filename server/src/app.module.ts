/**
 * ============================================================================
 * 模块：根模块（server/src/app.module.ts）
 * 职责：装配应用——导入全局配置/公共模块并挂载各 API 板块模块与健康检查。
 * 依赖：@nestjs/common；config/config.module；common/common.module；api/*。
 * ============================================================================
 */
import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module';
import { ConfigModule } from './config/config.module';
import { HealthController } from './health.controller';
import { BannersModule } from './api/banners/banners.module';
import { UserModule } from './api/user/user.module';
import { AdministratorModule } from './api/administrator/administrator.module';

/** AppModule —— 应用根模块：配置注入点 + 业务模块注册表 */
@Module({
  imports: [CommonModule, ConfigModule, BannersModule, UserModule, AdministratorModule],
  controllers: [HealthController],
})
export class AppModule {}
