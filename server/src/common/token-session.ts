/**
 * ============================================================================
 * 模块：公共层 / 令牌会话（server/src/common/token-session.ts）
 * 职责：普通用户与管理员共用的"不透明令牌会话"实现——签发、解析、注销、
 *       按账号吊销。两套体系只通过不同的前缀、不同的仓储与不同的有效区分隔，
 *       不再复制两份会话逻辑（防漂移）。
 * 依赖：node:crypto（随机令牌）。
 * ============================================================================
 */
import { randomBytes } from 'crypto';

/** SessionRecordBase —— 会话记录最小契约（user / administrator 共用） */
export interface SessionRecordBase {
  token: string;
  account: string;
  expiresAt: number;
  /** csrf —— 与 HttpOnly 会话配套的双提交令牌（旧记录可能缺失） */
  csrf?: string;
}

/** OpenedSession —— 签发结果（token 入 HttpOnly Cookie，csrf 入可读 Cookie） */
export interface OpenedSession {
  token: string;
  csrf: string;
}

/** SessionStore —— 会话持久化抽象（由各板块仓储实现） */
export interface SessionStore<T extends SessionRecordBase> {
  readSessions(): T[];
  writeSessions(sessions: T[]): void;
}

/** DEFAULT_TTL_MS —— 默认会话有效期（7 天） */
export const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** MAX_SESSIONS_PER_ACCOUNT —— 单账号并发会话上限（防无限签发撑大会话文件） */
const MAX_SESSIONS_PER_ACCOUNT = 5;

/**
 * TokenSession —— 令牌会话编排器
 * 类职责：把"清理过期 → 追加新会话 → 写回"收敛为一处；解析时严格校验前缀、
 *         登记状态与过期时间；写入前统一剔除过期记录，避免会话文件无限增长。
 */
export class TokenSession<T extends SessionRecordBase> {
  constructor(
    private readonly store: SessionStore<T>,
    private readonly prefix: string,
    private readonly ttlMs: number = DEFAULT_SESSION_TTL_MS,
  ) {}

  /** open —— 清理过期会话后签发新令牌与 CSRF 令牌（单账号最多保留 5 个会话） */
  open(account: string): OpenedSession {
    const now = Date.now();
    let sessions = this._alive(now);
    const mine = sessions.filter((s) => s.account === account);
    if (mine.length >= MAX_SESSIONS_PER_ACCOUNT) {
      const oldest = mine[0];
      sessions = sessions.filter((s) => s.token !== oldest.token);
    }
    const token = this.prefix + randomBytes(32).toString('hex');
    const csrf = randomBytes(32).toString('hex');
    sessions.push({ token, account, expiresAt: now + this.ttlMs, csrf } as T);
    this.store.writeSessions(sessions);
    return { token, csrf };
  }

  /** resolve —— 令牌 → 会话记录（前缀不符 / 未登记 / 已过期均返回 null） */
  resolve(token: string): T | null {
    if (!token || !token.startsWith(this.prefix)) {
      return null;
    }
    return this._alive(Date.now()).find((s) => s.token === token) || null;
  }

  /** resolveAccount —— 令牌 → 账号（不存在返回 null） */
  resolveAccount(token: string): string | null {
    return this.resolve(token)?.account || null;
  }

  /** revoke —— 删除单个会话（令牌不存在也视为成功） */
  revoke(token: string): void {
    this.store.writeSessions(this._alive(Date.now()).filter((s) => s.token !== token));
  }

  /** revokeAccount —— 吊销某账号的全部会话（可按令牌保留当前会话） */
  revokeAccount(account: string, keepToken?: string): void {
    this.store.writeSessions(
      this._alive(Date.now()).filter((s) => s.account !== account || s.token === keepToken),
    );
  }

  /** countForAccount —— 某账号当前有效会话数（限流/审计用） */
  countForAccount(account: string): number {
    return this._alive(Date.now()).filter((s) => s.account === account).length;
  }

  /** _alive —— 读取未过期会话（并顺带剔除过期项） */
  private _alive(now: number): T[] {
    return this.store.readSessions().filter((s) => s.expiresAt > now);
  }
}
