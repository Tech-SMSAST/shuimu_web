/**
 * ============================================================================
 * 模块：API 板块 / 管理员数据文件仓储（server/src/api/administrator/administrator.repository.ts）
 * 职责：server/runtime_data/admin/ 下 accounts.json 与 sessions.json 的读写。
 *       与 user 板块的仓储保持数据隔离（不同目录、不同令牌前缀），但共用
 *       口令哈希与会话编排实现，避免复制逻辑。
 *       首次运行且账号文件不存在时种子一个管理员：
 *         - 生产环境：必须通过 ADMIN_INITIAL_PASSWORD 提供，否则拒绝启动；
 *         - 本地环境：未提供时生成随机口令并写入 0600 的
 *           initial-admin-password.txt（日志只提示路径，不打印口令）。
 *       文件 0600、目录 0700；写入前保留 .bak，损坏时自动回退。
 * 依赖：node:fs / node:path / node:crypto / 公共口令模块 / Logger。
 * 导出：AdministratorFileRepository（实现）、ADMINISTRATOR_REPOSITORY（DI 令牌）。
 * ============================================================================
 */
import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { hashPasswordSync, newSalt } from '../../common/password';

/** AdministratorRecord —— accounts.json 单条管理员账号（只存盐+哈希） */
export interface AdministratorRecord {
  account: string;
  salt: string;
  hash: string;
  createdAt: string;
}

/** AdministratorSessionRecord —— sessions.json 单条会话 */
export interface AdministratorSessionRecord {
  token: string;
  account: string;
  expiresAt: number;
  csrf?: string;
}

/** DEFAULT_ADMIN_ACCOUNT —— 首次种子的管理员账号名（口令不再硬编码） */
const DEFAULT_ADMIN_ACCOUNT = 'admin';

/** FILE_MODE / DIR_MODE —— 运行时数据权限 */
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

/**
 * AdministratorFileRepository —— administrator_data/ 文件仓储实现
 * 生命周期：由 Nest DI 容器单例管理，供 administrator.service 调用。
 */
@Injectable()
export class AdministratorFileRepository {
  private readonly logger = new Logger('AdministratorFile');

  constructor(
    private readonly adminDataDir: string,
    private readonly initialPassword: string | null,
    private readonly isProduction: boolean,
  ) {
    // 生产首次启动必须有初始口令；账号文件已存在后即可从环境变量移除
    if (isProduction && !initialPassword && !fs.existsSync(this._accountsFile())) {
      throw new Error(
        '[AdministratorFile] 生产环境首次启动必须设置 ADMIN_INITIAL_PASSWORD（种子完成后可移除）',
      );
    }
  }

  /**
   * readAccounts —— 读取全部管理员账号
   * 文件不存在时种子一个管理员并落盘（生产必须显式提供初始口令）
   * @throws Error 生产环境缺少初始口令，或文件损坏且无备份时
   */
  readAccounts(): AdministratorRecord[] {
    const file = this._accountsFile();
    if (!fs.existsSync(file)) {
      return this._seed();
    }
    const accounts = this._readJson(file, (parsed) => (parsed as { accounts?: unknown }).accounts);
    if (!Array.isArray(accounts)) {
      throw new Error(`accounts.json 结构非法（accounts 不是数组）: ${file}`);
    }
    return accounts as AdministratorRecord[];
  }

  /** writeAccounts —— 原子写回全部管理员账号 */
  writeAccounts(accounts: AdministratorRecord[]): void {
    this._atomicWrite(this._accountsFile(), JSON.stringify({ accounts }, null, 2) + '\n');
    this.logger.log(`已写回管理员账号 ${accounts.length} 条`);
  }

  /** readSessions —— 读取全部管理员会话（自动剔除过期项） */
  readSessions(): AdministratorSessionRecord[] {
    const file = this._sessionsFile();
    if (!fs.existsSync(file)) {
      return [];
    }
    const sessions = this._readJson(file, (parsed) => (parsed as { sessions?: unknown }).sessions);
    if (!Array.isArray(sessions)) {
      throw new Error(`sessions.json 结构非法（sessions 不是数组）: ${file}`);
    }
    return (sessions as AdministratorSessionRecord[]).filter((s) => s.expiresAt > Date.now());
  }

  /** writeSessions —— 原子写回未过期会话 */
  writeSessions(sessions: AdministratorSessionRecord[]): void {
    const alive = sessions.filter((s) => s.expiresAt > Date.now());
    this._atomicWrite(this._sessionsFile(), JSON.stringify({ sessions: alive }, null, 2) + '\n');
  }

  /** _seed —— 种子首个管理员（口令来源见文件头注释） */
  private _seed(): AdministratorRecord[] {
    if (this.isProduction && !this.initialPassword) {
      throw new Error(
        '[AdministratorFile] 生产环境缺少 ADMIN_INITIAL_PASSWORD，拒绝自动创建默认管理员',
      );
    }
    let password = this.initialPassword;
    let passwordFile: string | null = null;
    if (!password) {
      password = randomBytes(12).toString('base64url');
      passwordFile = path.join(this.adminDataDir, 'initial-admin-password.txt');
    }
    const salt = newSalt();
    const record: AdministratorRecord = {
      account: DEFAULT_ADMIN_ACCOUNT,
      salt,
      hash: hashPasswordSync(password, salt),
      createdAt: new Date().toISOString(),
    };
    this.writeAccounts([record]);
    if (passwordFile) {
      fs.writeFileSync(passwordFile, password + '\n', { mode: FILE_MODE });
      this.logger.warn(
        `账号文件不存在，已生成随机管理员 ${DEFAULT_ADMIN_ACCOUNT}；口令见 ${passwordFile}（首次登录后请立即修改并删除该文件）`,
      );
    } else {
      this.logger.log(
        `账号文件不存在，已使用 ADMIN_INITIAL_PASSWORD 种子管理员 ${DEFAULT_ADMIN_ACCOUNT}（首次登录后请立即修改）`,
      );
    }
    return [record];
  }

  /** clearInitialPassword —— 管理员改密后删除启动生成的明文口令文件 */
  clearInitialPassword(): void {
    const file = path.join(this.adminDataDir, 'initial-admin-password.txt');
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      this.logger.log('已删除 initial-admin-password.txt');
    }
  }

  private _accountsFile(): string {
    return path.join(this.adminDataDir, 'accounts.json');
  }

  private _sessionsFile(): string {
    return path.join(this.adminDataDir, 'sessions.json');
  }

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

  private _atomicWrite(file: string, content: string): void {
    fs.mkdirSync(this.adminDataDir, { recursive: true, mode: DIR_MODE });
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

/** ADMINISTRATOR_REPOSITORY —— 仓储抽象的 DI 令牌（service 依赖此令牌而非实现） */
export const ADMINISTRATOR_REPOSITORY = Symbol('ADMINISTRATOR_REPOSITORY');
