/**
 * ============================================================================
 * 模块：API 板块 / 用户服务（server/src/api/user/user.service.ts）
 * 职责：普通用户的注册/登录/登出/会话解析/改密/注销/资料导出业务。
 *       - 口令：公共模块异步 scrypt（不阻塞事件循环），账号不存在时执行等价
 *         哈希，消除时序枚举；
 *       - 令牌：公共 TokenSession（"u." 前缀，7 天有效，服务端只存不透明令牌，
 *         写入时自动清理过期会话）；
 *       - 限流：登录/注册按 IP 与账号双维度限制，连续失败锁定；
 *       - 与 administrator 板块使用不同目录、不同前缀，用户令牌在管理员接口
 *         上永远无效（防提权）。
 * 依赖：@nestjs/common；USER_REPOSITORY；RateLimitService；common/*。
 * ============================================================================
 */
import {
  BadRequestException, ConflictException, Inject, Injectable, Logger,
  NotFoundException, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import {
  ACCOUNT_MESSAGE, ACCOUNT_PATTERN, EMAIL_PATTERN, PASSWORD_MAX_LENGTH,
  PASSWORD_MESSAGE, PASSWORD_MIN_LENGTH, PROFILE_LIMITS,
} from '../../common/contracts';
import { burnPassword, hashPassword, newSalt, verifyPassword } from '../../common/password';
import { RateLimitService } from '../../common/rate-limit.service';
import { TokenSession } from '../../common/token-session';
import { AccountRecord, SessionRecord, UserProfile, USER_REPOSITORY } from './user.repository';

/** TOKEN_PREFIX —— 用户令牌前缀（管理员令牌为 "a."） */
const TOKEN_PREFIX = 'u.';

/** AVATAR_MAX_BYTES —— 头像解码后大小上限（1MB） */
const AVATAR_MAX_BYTES = 1024 * 1024;

/** MAX_ACCOUNTS —— 文件存储的账号总量上限（防批量注册撑满磁盘；迁库后移除） */
const MAX_ACCOUNTS = 5000;

/** UserRepositoryPort —— service 依赖的仓储抽象（USER_REPOSITORY 的实现契约） */
interface UserRepositoryPort {
  readAccounts(): AccountRecord[];
  writeAccounts(accounts: AccountRecord[]): void;
  readSessions(): SessionRecord[];
  writeSessions(sessions: SessionRecord[]): void;
  readAvatar(account: string): { data: Buffer; mime: string; etag: string } | null;
  writeAvatar(account: string, data: Buffer, ext: 'png' | 'jpg'): void;
  deleteAvatar(account: string): void;
  deleteUserData(account: string): void;
  ensureUserDir(account: string): string;
  readProfile(account: string): UserProfile | null;
  writeProfile(account: string, profile: UserProfile): void;
}

/** ExportBody —— 账号数据导出（个人数据可携带权的最小实现） */
export interface UserExport {
  account: string;
  createdAt: string;
  profile: UserProfile | null;
}

/**
 * UserService —— 普通用户业务服务
 * 生命周期：Nest 单例；会话编排器共享同一仓储实例。
 */
@Injectable()
export class UserService {
  private readonly logger = new Logger('UserService');
  private readonly sessions: TokenSession<SessionRecord>;

  constructor(
    @Inject(USER_REPOSITORY)
    private readonly repository: UserRepositoryPort,
    private readonly rateLimit: RateLimitService,
  ) {
    this.sessions = new TokenSession(repository, TOKEN_PREFIX);
  }

  /** signup —— 注册（查重 → 异步哈希 → 落盘 → 建目录 → 自动登录） */
  async signup(
    account: string,
    password: string,
    ip: string,
  ): Promise<{ saved: boolean; token: string; csrf: string; account: string }> {
    this._assertCredential(account, password);
    this.rateLimit.assertSignupAllowed(ip);
    this.rateLimit.assertLoginAllowed('signup:' + account, 'signup:' + ip);
    const accounts = this.repository.readAccounts();
    if (accounts.length >= MAX_ACCOUNTS) {
      throw new ServiceUnavailableException('注册人数已达上限，请联系管理员');
    }
    if (accounts.some((a) => a.account === account)) {
      throw new ConflictException(`账号已被注册: ${account}`);
    }
    const salt = newSalt();
    const hash = await hashPassword(password, salt);
    // 哈希是异步的：等待期间可能有并发注册，写回前基于最新快照再查重
    const latest = this.repository.readAccounts();
    if (latest.some((a) => a.account === account)) {
      throw new ConflictException(`账号已被注册: ${account}`);
    }
    this.repository.writeAccounts([
      ...latest,
      { account, salt, hash, createdAt: new Date().toISOString() },
    ]);
    this.repository.ensureUserDir(account);
    this.logger.log(`新用户注册: ${account}`);
    const session = this.sessions.open(account);
    return { saved: true, token: session.token, csrf: session.csrf, account };
  }

  /** signin —— 登录（账号不存在也执行等价哈希，返回统一文案） */
  async signin(
    account: string,
    password: string,
    ip: string,
  ): Promise<{ success: boolean; token: string; csrf: string; account: string }> {
    this.rateLimit.assertLoginAllowed('login:' + account, 'signin:' + ip);
    const record = this.repository.readAccounts().find((a) => a.account === account);
    if (!record) {
      await burnPassword(password);
      this.rateLimit.recordFailure('login:' + account);
      throw new UnauthorizedException('账号或密码错误');
    }
    if (!(await verifyPassword(password, record.salt, record.hash))) {
      this.rateLimit.recordFailure('login:' + account);
      throw new UnauthorizedException('账号或密码错误');
    }
    this.rateLimit.recordSuccess('login:' + account);
    this.logger.log(`用户登录: ${account}`);
    const session = this.sessions.open(account);
    return { success: true, token: session.token, csrf: session.csrf, account };
  }

  /** signout —— 登出（删除对应会话，令牌即刻失效；不存在也返回成功） */
  signout(token: string): { success: boolean } {
    this.sessions.revoke(token);
    return { success: true };
  }

  /** requireSession —— 令牌 → 账号与 CSRF；无效抛 401 */
  requireSession(token: string): { account: string; csrf: string } {
    const hit = this.sessions.resolve(token);
    if (!hit) {
      throw new UnauthorizedException('登录已失效，请重新登录');
    }
    return { account: hit.account, csrf: hit.csrf || '' };
  }

  /** getAvatar —— 本人头像（含 ETag） */
  getAvatar(token: string): { data: Buffer; mime: string; etag: string } {
    const { account } = this.requireSession(token);
    const avatar = this.repository.readAvatar(account);
    if (!avatar) {
      throw new NotFoundException('尚未设置头像');
    }
    return avatar;
  }

  /** saveAvatar —— 保存头像（base64 → 魔数/大小校验 → 落盘） */
  saveAvatar(token: string, imageBase64: string): { saved: boolean } {
    const { account } = this.requireSession(token);
    const data = Buffer.from(imageBase64, 'base64');
    if (data.length === 0 || data.length > AVATAR_MAX_BYTES) {
      throw new BadRequestException('头像图片解码后须在 1MB 以内');
    }
    const isPng = data.length > 8 &&
      data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
    const isJpeg = data.length > 3 &&
      data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
    if (!isPng && !isJpeg) {
      throw new BadRequestException('仅支持 JPG/JPEG/PNG 格式的图片');
    }
    this.repository.writeAvatar(account, data, isPng ? 'png' : 'jpg');
    this.logger.log(`用户头像已更新: ${account}（${data.length}B）`);
    return { saved: true };
  }

  /** getProfile —— 读取本人资料（null=尚未填写） */
  getProfile(token: string): { account: string; profile: UserProfile | null } {
    const { account } = this.requireSession(token);
    return { account, profile: this.repository.readProfile(account) };
  }

  /** saveProfile —— 保存本人资料（长度/邮箱在服务层复验） */
  saveProfile(
    token: string,
    raw: { name?: string; email?: string; studentId?: string; bio?: string },
  ): { saved: boolean } {
    const { account } = this.requireSession(token);
    const profile: UserProfile = {
      name: (raw.name || '').trim(),
      email: (raw.email || '').trim(),
      studentId: (raw.studentId || '').trim(),
      bio: (raw.bio || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    this._assertProfile(profile);
    this.repository.writeProfile(account, profile);
    this.logger.log(`用户资料已更新: ${account}`);
    return { saved: true };
  }

  /** exportAccount —— 导出本人账号与资料（数据可携带） */
  exportAccount(token: string): UserExport {
    const { account } = this.requireSession(token);
    const record = this.repository.readAccounts().find((a) => a.account === account);
    return {
      account,
      createdAt: record ? record.createdAt : '',
      profile: this.repository.readProfile(account),
    };
  }

  /**
   * changePassword —— 修改口令
   * 成功后吊销该账号其它会话（当前会话保留），降低令牌泄露后的持续影响。
   */
  async changePassword(
    token: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<{ success: boolean }> {
    const { account } = this.requireSession(token);
    this._assertPassword(newPassword);
    this.rateLimit.assertLoginAllowed('pw:' + account, 'pw:' + account);
    const record = this.repository.readAccounts().find((a) => a.account === account);
    if (!record || !(await verifyPassword(oldPassword, record.salt, record.hash))) {
      this.rateLimit.recordFailure('pw:' + account);
      throw new UnauthorizedException('原密码错误');
    }
    this.rateLimit.recordSuccess('pw:' + account);
    const salt = newSalt();
    const hash = await hashPassword(newPassword, salt);
    this.repository.writeAccounts(
      this.repository.readAccounts().map((a) =>
        a.account === account ? { ...a, salt, hash } : a,
      ),
    );
    this.sessions.revokeAccount(account, token);
    this.logger.log(`用户修改密码: ${account}`);
    return { success: true };
  }

  /**
   * deleteAccount —— 注销账号（口令复核 → 删账号/会话/资料/头像）
   * 说明：这是"删除权"的实现；服务器备份中的历史副本不在本接口范围。
   */
  async deleteAccount(
    token: string,
    password: string,
  ): Promise<{ deleted: boolean }> {
    const { account } = this.requireSession(token);
    this.rateLimit.assertLoginAllowed('delete:' + account, 'delete:' + account);
    const record = this.repository.readAccounts().find((a) => a.account === account);
    if (!record || !(await verifyPassword(password, record.salt, record.hash))) {
      this.rateLimit.recordFailure('delete:' + account);
      throw new UnauthorizedException('密码错误');
    }
    this.repository.writeAccounts(
      this.repository.readAccounts().filter((a) => a.account !== account),
    );
    this.sessions.revokeAccount(account);
    this.repository.deleteAvatar(account);
    this.repository.deleteUserData(account);
    this.logger.log(`用户注销账号: ${account}`);
    return { deleted: true };
  }

  /** resetPasswordByAdmin —— 管理员重置用户口令（无邮箱渠道时的找回通道） */
  async resetPasswordByAdmin(account: string, newPassword: string): Promise<{ success: boolean }> {
    this._assertPassword(newPassword);
    const accounts = this.repository.readAccounts();
    if (!accounts.some((a) => a.account === account)) {
      throw new NotFoundException('账号不存在');
    }
    const salt = newSalt();
    const hash = await hashPassword(newPassword, salt);
    this.repository.writeAccounts(
      this.repository.readAccounts().map((a) => (a.account === account ? { ...a, salt, hash } : a)),
    );
    this.sessions.revokeAccount(account);
    this.rateLimit.recordSuccess('login:' + account);
    this.rateLimit.recordSuccess('pw:' + account);
    this.logger.log(`管理员重置用户密码: ${account}`);
    return { success: true };
  }

  /** _assertCredential —— 注册/登录前的服务层复验（DTO 之外的第二道防线） */
  private _assertCredential(account: string, password: string): void {
    if (!ACCOUNT_PATTERN.test(account)) {
      throw new BadRequestException(ACCOUNT_MESSAGE);
    }
    this._assertPassword(password);
  }

  /** _assertPassword —— 口令长度复验 */
  private _assertPassword(password: string): void {
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new BadRequestException(PASSWORD_MESSAGE);
    }
  }

  /** _assertProfile —— 资料长度与邮箱格式复验 */
  private _assertProfile(profile: UserProfile): void {
    if (profile.name.length > PROFILE_LIMITS.name) {
      throw new BadRequestException(`姓名长度须不超过 ${PROFILE_LIMITS.name} 字`);
    }
    if (profile.email.length > PROFILE_LIMITS.email) {
      throw new BadRequestException(`邮箱长度须不超过 ${PROFILE_LIMITS.email} 字符`);
    }
    if (profile.studentId.length > PROFILE_LIMITS.studentId) {
      throw new BadRequestException(`学号长度须不超过 ${PROFILE_LIMITS.studentId} 字符`);
    }
    if (profile.bio.length > PROFILE_LIMITS.bio) {
      throw new BadRequestException(`个人简介长度须不超过 ${PROFILE_LIMITS.bio} 字`);
    }
    if (profile.email && !EMAIL_PATTERN.test(profile.email)) {
      throw new BadRequestException('邮箱格式不正确');
    }
  }
}
