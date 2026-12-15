/**
 * ============================================================================
 * 模块：API 板块 / 用户数据文件仓储（server/src/api/user/user.repository.ts）
 * 职责：server/runtime_data/user/ 下 accounts.json / sessions.json / 资料与头像
 *       的读写——同板块的 user.service 只依赖本仓储的抽象接口，不直接触碰文件系统。
 *       目录与文件按需自动创建；文件 0600、目录 0700；写入前保留 .bak 备份，
 *       读取损坏时自动回退备份（原子写 + 恢复）。
 * 依赖：node:fs / node:path / node:crypto（头像 ETag）/ @nestjs/common Logger。
 * 导出：UserFileRepository（实现）、USER_REPOSITORY（DI 令牌）、数据契约。
 * ============================================================================
 */
import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/** AccountRecord —— accounts.json 单条账号（只存盐+哈希，绝不落明文密码） */
export interface AccountRecord {
  account: string;
  salt: string;
  hash: string;
  createdAt: string;
}

/** SessionRecord —— sessions.json 单条会话（expiresAt 为毫秒时间戳） */
export interface SessionRecord {
  token: string;
  account: string;
  expiresAt: number;
  csrf?: string;
}

/** UserProfile —— <account>/profile.json 的资料契约（全字段字符串，空串=未填写） */
export interface UserProfile {
  name: string;
  email: string;
  studentId: string;
  bio: string;
  updatedAt: string;
}

/** AvatarData —— 头像字节 + MIME + 内容哈希（ETag） */
export interface AvatarData {
  data: Buffer;
  mime: string;
  etag: string;
}

/** FILE_MODE / DIR_MODE —— 运行时数据权限（仅进程用户可读写） */
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

/**
 * UserFileRepository —— user_data/ 文件仓储实现
 * 类职责：账号/会话/资料/头像与文件形态互转；读取带结构防御与备份回退；
 *         写入统一走"备份旧文件 → 写临时文件 → 原子改名"。
 * 生命周期：由 Nest DI 容器单例管理，供 user.service 调用。
 */
@Injectable()
export class UserFileRepository {
  private readonly logger = new Logger('UserFile');

  constructor(private readonly userDataDir: string) {}

  /** readAccounts —— 读取全部账号；文件不存在返回空数组；损坏时回退 .bak */
  readAccounts(): AccountRecord[] {
    const file = this._accountsFile();
    if (!fs.existsSync(file)) {
      return [];
    }
    const accounts = this._readJson(file, (parsed) => (parsed as { accounts?: unknown }).accounts);
    if (!Array.isArray(accounts)) {
      throw new Error(`accounts.json 结构非法（accounts 不是数组）: ${file}`);
    }
    return accounts as AccountRecord[];
  }

  /** writeAccounts —— 原子写回全部账号（目录 0700 / 文件 0600 / 保留 .bak） */
  writeAccounts(accounts: AccountRecord[]): void {
    this._atomicWrite(this._accountsFile(), JSON.stringify({ accounts }, null, 2) + '\n');
    this.logger.log(`已写回用户账号 ${accounts.length} 条`);
  }

  /** readSessions —— 读取全部会话；文件不存在返回空数组 */
  readSessions(): SessionRecord[] {
    const file = this._sessionsFile();
    if (!fs.existsSync(file)) {
      return [];
    }
    const sessions = this._readJson(file, (parsed) => (parsed as { sessions?: unknown }).sessions);
    if (!Array.isArray(sessions)) {
      throw new Error(`sessions.json 结构非法（sessions 不是数组）: ${file}`);
    }
    return (sessions as SessionRecord[]).filter((s) => s.expiresAt > Date.now());
  }

  /** writeSessions —— 原子写回未过期会话（写入前再次过滤，防止文件无限增长） */
  writeSessions(sessions: SessionRecord[]): void {
    const alive = sessions.filter((s) => s.expiresAt > Date.now());
    this._atomicWrite(this._sessionsFile(), JSON.stringify({ sessions: alive }, null, 2) + '\n');
  }

  /** readAvatar —— 读取头像字节；未设置返回 null（先查 .png 再查 .jpg） */
  readAvatar(account: string): AvatarData | null {
    for (const [ext, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg']] as const) {
      const file = this._avatarFile(account, ext);
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file);
        return { data, mime, etag: '"' + createHash('sha256').update(data).digest('hex') + '"' };
      }
    }
    return null;
  }

  /** writeAvatar —— 原子写回头像（清掉旧扩展名残留，保证读取唯一） */
  writeAvatar(account: string, data: Buffer, ext: 'png' | 'jpg'): void {
    const other = this._avatarFile(account, ext === 'png' ? 'jpg' : 'png');
    if (fs.existsSync(other)) {
      fs.unlinkSync(other);
    }
    this._atomicWrite(this._avatarFile(account, ext), data);
    this.logger.log(`已写回用户头像 ${account}.${ext}（${data.length}B）`);
  }

  /** deleteAvatar —— 删除头像（账号注销时调用；不存在忽略） */
  deleteAvatar(account: string): void {
    for (const ext of ['png', 'jpg'] as const) {
      const file = this._avatarFile(account, ext);
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }
  }

  /** deleteUserData —— 删除用户专属目录（资料等；账号注销时调用） */
  deleteUserData(account: string): void {
    fs.rmSync(this._userDir(account), { recursive: true, force: true });
  }

  /** ensureUserDir —— 创建用户专属目录 <account>/（注册时调用） */
  ensureUserDir(account: string): string {
    const dir = this._userDir(account);
    fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    try {
      fs.chmodSync(dir, DIR_MODE);
    } catch (_e) {
      /* 非 POSIX 文件系统忽略 */
    }
    this.logger.log(`已创建用户目录: ${dir}`);
    return dir;
  }

  /** readProfile —— 读取用户资料；文件不存在返回 null */
  readProfile(account: string): UserProfile | null {
    const file = path.join(this._userDir(account), 'profile.json');
    if (!fs.existsSync(file)) {
      return null;
    }
    const parsed = this._readJson(file, (value) => value) as Partial<UserProfile>;
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      studentId: typeof parsed.studentId === 'string' ? parsed.studentId : '',
      bio: typeof parsed.bio === 'string' ? parsed.bio : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  }

  /** writeProfile —— 原子写回用户资料 */
  writeProfile(account: string, profile: UserProfile): void {
    this._atomicWrite(
      path.join(this._userDir(account), 'profile.json'),
      JSON.stringify(profile, null, 2) + '\n',
    );
    this.logger.log(`已写回用户资料 ${account}（updatedAt=${profile.updatedAt}）`);
  }

  private _avatarFile(account: string, ext: 'png' | 'jpg'): string {
    // 账号已过 ^[A-Za-z0-9]{4,30}$ 校验，作文件名无路径穿越风险
    return path.join(this.userDataDir, 'avatars', account + '.' + ext);
  }

  private _userDir(account: string): string {
    // 账号已过 ^[A-Za-z0-9]{4,30}$ 校验，作目录名无路径穿越风险
    return path.join(this.userDataDir, account);
  }

  private _accountsFile(): string {
    return path.join(this.userDataDir, 'accounts.json');
  }

  private _sessionsFile(): string {
    return path.join(this.userDataDir, 'sessions.json');
  }

  /**
   * _readJson —— 读取并解析 JSON；损坏时回退同名 .bak
   * @param file 目标文件；picker 从解析结果中取业务字段
   * @throws Error 主文件与备份均不可用时（带路径上下文）
   */
  private _readJson(file: string, picker: (parsed: unknown) => unknown): unknown {
    try {
      return picker(JSON.parse(fs.readFileSync(file, 'utf-8')));
    } catch (error) {
      const backup = file + '.bak';
      if (fs.existsSync(backup)) {
        this.logger.warn(`数据文件损坏，已回退备份: ${path.basename(file)}`);
        return picker(JSON.parse(fs.readFileSync(backup, 'utf-8')));
      }
      throw new Error(
        `数据文件损坏且无备份: ${file}（${error instanceof Error ? error.message : String(error)}）`,
      );
    }
  }

  /**
   * _atomicWrite —— 备份旧文件后原子写（临时文件 0600 → rename）
   * 输入：content 文本（JSON）或二进制（头像图片）
   */
  private _atomicWrite(file: string, content: string | Buffer): void {
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    if (fs.existsSync(file)) {
      try {
        fs.copyFileSync(file, file + '.bak');
      } catch (_e) {
        /* 备份失败不阻断主写入 */
      }
    }
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, content, { mode: FILE_MODE });
    fs.renameSync(tmp, file);
    try {
      fs.chmodSync(file, FILE_MODE);
    } catch (_e) {
      /* 非 POSIX 文件系统忽略 */
    }
  }
}

/** USER_REPOSITORY —— 仓储抽象的 DI 令牌（service 依赖此令牌而非实现） */
export const USER_REPOSITORY = Symbol('USER_REPOSITORY');
