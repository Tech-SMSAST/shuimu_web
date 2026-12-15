/**
 * ============================================================================
 * 模块：API 板块 / 管理员模块装配（server/src/api/administrator/administrator.module.ts）
 * 职责：装配 administrator 板块的控制器/服务/仓储，并把配置层的目录与
 *       初始口令策略注入仓储实现（依赖倒置：service 只见抽象令牌）。
 *       导入 UserModule 以提供"管理员重置用户口令"能力。
 *       导出 AdministratorService 供 banners 等板块做管理员令牌强校验。
 * 依赖：@nestjs/common；配置层 'APP_CONFIG'；user 板块；同目录仓储实现。
 * ============================================================================
 */
import { Module } from '@nestjs/common';
import { ServerConfig } from '../../config/configuration';
import { UserModule } from '../user/user.module';
import { AdministratorFileRepository, ADMINISTRATOR_REPOSITORY } from './administrator.repository';
import { AdministratorController } from './administrator.controller';
import { AdministratorService } from './administrator.service';

/** AdministratorModule —— 管理员模块（controller + service + 仓储绑定，对外导出校验服务） */
@Module({
  imports: [UserModule],
  controllers: [AdministratorController],
  providers: [
    AdministratorService,
    {
      provide: ADMINISTRATOR_REPOSITORY,
      useFactory: (config: ServerConfig) => {
        const repository = new AdministratorFileRepository(
          config.adminDataDir,
          config.adminInitialPassword,
          config.isProduction,
        );
        // 启动即完成首管理员种子（本地随机口令会立即写入 0600 文件）
        repository.readAccounts();
        return repository;
      },
      inject: ['APP_CONFIG'],
    },
  ],
  exports: [AdministratorService],
})
export class AdministratorModule {}
