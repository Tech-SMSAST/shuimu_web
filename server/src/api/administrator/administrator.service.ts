/**
 * ============================================================================
 * 模块：API 板块 / 管理员服务（server/src/api/administrator/administrator.service.ts）
 * 职责：管理员登录/登出/会话解析、令牌强校验，以及管理员自身的改密、
 *       新建管理员、管理员列表。与 user 板块使用不同数据目录、不同令牌前缀
 *       （"a."），用户令牌在管理员校验上永远无效；口令哈希与会话编排复用
 *       公共模块，避免复制逻辑。
 * 依赖：@nestjs/common；ADMINISTRATOR_REPOSITORY；RateLimitService；common/*。
 * ============================================================================
 */
import {
  BadRequestException, ConflictException, Inject, Injectable, Logger,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ACCOUNT_MESSAGE, ACCOUNT_PATTERN, PASSWORD_MAX_LENGTH, PASSWORD_MESSAGE,
  PASSWORD_MIN_LENGTH,
} from '../../common/contracts';
import { burnPassword, hashPassword, newSalt, verifyPassword } from '../../common/password';
import { RateLimitService } from '../../common/rate-limit.service';
import { TokenSession } from '../../common/token-session';
import {
  AdministratorRecord, AdministratorSessionRecord, ADMINISTRATOR_REPOSITORY,
} from './administrator.repository';

/** TOKEN_PREFIX —— 管理员令牌前缀（普通用户为 "u."） */
const TOKEN_PREFIX = 'a.';

/** AdministratorRepositoryPort —— service 依赖的仓储抽象 */
interface AdministratorRepositoryPort {
  readAccounts(): AdministratorRecord[];
  writeAccounts(accounts: AdministratorRecord[]): void;
  readSessions(): AdministratorSessionRecord[];
  writeSessions(sessions: AdministratorSessionRecord[]): void;
  clearInitialPassword?(): void;
}

/** AdministratorPublic —— 对外返回的管理员信息（不含哈希） */
export interface AdministratorPublic {
  account: string;
  createdAt: string;
}

/**
 * AdministratorService —— 管理员业务服务
 * 生命周期：Nest 单例。
 */
@Injectable()
export class AdministratorService {
  private readonly logger = new Logger('AdministratorService');
  private readonly sessions: TokenSession<AdministratorSessionRecord>;

  constructor(
    @Inject(ADMINISTRATOR_REPOSITORY)
    private readonly repository: AdministratorRepositoryPort,
    private readonly rateLimit: RateLimitService,
  ) {
    this.sessions = new TokenSession(repository, TOKEN_PREFIX);
  }

  /** signin —— 管理员登录（账号不存在也执行等价哈希） */
  async signin(
    account: string,
    password: string,
    ip: string,
  ): Promise<{ success: boolean; token: string; csrf: string; account: string }> {
    this.rateLimit.assertLoginAllowed('admin:' + account, 'admin-signin:' + ip);
    const record = this.repository.readAccounts().find((a) => a.account === account);
    if (!record) {
      await burnPassword(password);
      this.rateLimit.recordFailure('admin:' + account);
      throw new UnauthorizedException('管理员账号或密码错误');
    }
    if (!(await verifyPassword(password, record.salt, record.hash))) {
      this.rateLimit.recordFailure('admin:' + account);
      throw new UnauthorizedException('管理员账号或密码错误');
    }
    this.rateLimit.recordSuccess('admin:' + account);
    this.logger.log(`管理员登录: ${account}`);
    const session = this.sessions.open(account);
    return { success: true, token: session.token, csrf: session.csrf, account };
  }

  /** signout —— 管理员登出（删除对应会话） */
  signout(token: string): { success: boolean } {
    this.sessions.revoke(token);
    return { success: true };
  }

  /** requireSession —— 解析令牌（供 /me） */
  requireSession(token: string): { account: string; csrf: string } {
    const hit = this.sessions.resolve(token);
    if (!hit) {
      throw new UnauthorizedException('管理员登录已失效，请重新登录');
    }
    return { account: hit.account, csrf: hit.csrf || '' };
  }

  /** requireValidToken —— 供其他板块调用的管理员令牌强校验 */
  requireValidToken(token?: string): { account: string; csrf: string } {
    const hit = token ? this.sessions.resolve(token) : null;
    if (!hit) {
      throw new UnauthorizedException('需要管理员登录后才能执行此操作');
    }
    return { account: hit.account, csrf: hit.csrf || '' };
  }

  /** changePassword —— 管理员修改自己的口令；吊销其它会话 */
  async changePassword(
    token: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<{ success: boolean }> {
    const { account } = this.requireSession(token);
    this._assertPassword(newPassword);
    this.rateLimit.assertLoginAllowed('admin-pw:' + account, 'admin-pw:' + account);
    const record = this.repository.readAccounts().find((a) => a.account === account);
    if (!record || !(await verifyPassword(oldPassword, record.salt, record.hash))) {
      this.rateLimit.recordFailure('admin-pw:' + account);
      throw new UnauthorizedException('原密码错误');
    }
    this.rateLimit.recordSuccess('admin-pw:' + account);
    const salt = newSalt();
    const hash = await hashPassword(newPassword, salt);
    this.repository.writeAccounts(
      this.repository.readAccounts().map((a) =>
        a.account === account ? { ...a, salt, hash } : a,
      ),
    );
    this.sessions.revokeAccount(account, token);
    if (typeof this.repository.clearInitialPassword === 'function') {
      this.repository.clearInitialPassword();
    }
    this.logger.log(`管理员修改密码: ${account}`);
    return { success: true };
  }

  /** createAdministrator —— 管理员创建管理员（无公开注册入口） */
  async createAdministrator(
    token: string,
    account: string,
    password: string,
  ): Promise<{ created: boolean; account: string }> {
    this.requireValidToken(token);
    if (!ACCOUNT_PATTERN.test(account)) {
      throw new BadRequestException(ACCOUNT_MESSAGE);
    }
    this._assertPassword(password);
    const accounts = this.repository.readAccounts();
    if (accounts.some((a) => a.account === account)) {
      throw new ConflictException(`管理员账号已存在: ${account}`);
    }
    const salt = newSalt();
    const hash = await hashPassword(password, salt);
    // 异步哈希期间可能并发建号，写回前基于最新快照再查重
    const latest = this.repository.readAccounts();
    if (latest.some((a) => a.account === account)) {
      throw new ConflictException(`管理员账号已存在: ${account}`);
    }
    this.repository.writeAccounts([
      ...latest,
      { account, salt, hash, createdAt: new Date().toISOString() },
    ]);
    this.logger.log(`管理员新建管理员: ${account}`);
    return { created: true, account };
  }

  /** listAdministrators —— 管理员列表（不含哈希/盐） */
  /** listAdministrators —— 管理员列表（不含哈希/盐） */
  listAdministrators(token: string): AdministratorPublic[] {
    this.requireValidToken(token);
    return this.repository.readAccounts().map((a) => ({
      account: a.account,
      createdAt: a.createdAt,
    }));
  }

  /** _assertPassword —— 口令长度复验 */
  private _assertPassword(password: string): void {
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new BadRequestException(PASSWORD_MESSAGE);
    }
  }
}
