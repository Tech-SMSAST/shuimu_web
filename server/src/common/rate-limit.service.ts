/**
 * ============================================================================
 * 模块：公共层 / 限流与登录失败锁定（server/src/common/rate-limit.service.ts）
 * 职责：进程内固定窗口限流（零第三方依赖）——覆盖全局 API 频率、登录/注册
 *       频率与连续失败锁定。单实例部署足够；多实例时应替换为 Redis 等共享存储。
 * 依赖：@nestjs/common（HttpException）。
 * ============================================================================
 */
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

/** Bucket —— 固定窗口计数桶 */
interface Bucket {
  count: number;
  resetAt: number;
}

/** FailureRecord —— 连续失败记录（账号维度） */
interface FailureRecord {
  count: number;
  lockedUntil: number;
}

/** IP_MAX_ATTEMPTS —— 单 IP 窗口内最大请求数（校园 NAT 下全校共享出口 IP，不能过小） */
export const IP_MAX_ATTEMPTS = 300;

/** SIGNUP_IP_MAX / SIGNUP_WINDOW_MS —— 单 IP 注册频率（防批量建号/磁盘填充） */
export const SIGNUP_IP_MAX = 100;
export const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

/** LOGIN_WINDOW_MS —— 登录限流窗口（5 分钟） */
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;

/** LOCK_AFTER_FAILURES —— 连续失败达到该次数即锁定 */
export const LOCK_AFTER_FAILURES = 5;

/** LOCK_MS —— 锁定时长（15 分钟） */
export const LOCK_MS = 15 * 60 * 1000;

/** MAX_BUCKETS —— 内存清理阈值（防止键空间无限增长） */
const MAX_BUCKETS = 10000;

/**
 * RateLimitService —— 限流器
 * 类职责：固定窗口计数、登录失败计数与锁定、过期键清理。
 * 生命周期：Nest 单例；进程重启后计数清零（可接受，生产可换共享存储）。
 */
@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, Bucket>();
  private readonly failures = new Map<string, FailureRecord>();

  /**
   * allow —— 通用固定窗口限流
   * @returns true=放行；false=超限（调用方决定如何响应）
   */
  allow(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    this._prune(now);
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (bucket.count >= max) {
      return false;
    }
    bucket.count += 1;
    return true;
  }

  /** retryAfterSeconds —— 当前窗口剩余秒数（至少 1） */
  retryAfterSeconds(key: string, windowMs: number): number {
    const bucket = this.buckets.get(key);
    if (!bucket) {
      return Math.ceil(windowMs / 1000);
    }
    return Math.max(1, Math.ceil((bucket.resetAt - Date.now()) / 1000));
  }

  /**
   * assertLoginAllowed —— 登录/注册入口检查
   * 规则：账号已锁定 → 429；窗口内尝试超限 → 429。
   * @param key 建议 `${ip}|${account}`（账号维度）或 `signup|${ip}`
   */
  assertLoginAllowed(key: string, ipKey: string): void {
    const now = Date.now();
    const record = this.failures.get(key);
    if (record && record.lockedUntil > now) {
      const seconds = Math.ceil((record.lockedUntil - now) / 1000);
      throw new HttpException(
        `尝试次数过多，请在 ${Math.ceil(seconds / 60)} 分钟后重试`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (!this.allow('ip:' + ipKey, IP_MAX_ATTEMPTS, LOGIN_WINDOW_MS)) {
      throw new HttpException('请求过于频繁，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /** assertSignupAllowed —— 注册频率检查（单 IP 每小时上限） */
  assertSignupAllowed(ip: string): void {
    if (!this.allow('signup-ip:' + ip, SIGNUP_IP_MAX, SIGNUP_WINDOW_MS)) {
      throw new HttpException('注册过于频繁，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /** recordFailure —— 记录一次失败（账号维度）；达到阈值后锁定 */
  recordFailure(key: string): void {
    const now = Date.now();
    this._prune(now);
    const record = this.failures.get(key);
    if (!record) {
      this.failures.set(key, { count: 1, lockedUntil: 0 });
      return;
    }
    // 锁定已过期：重新开始计数
    if (record.lockedUntil !== 0 && record.lockedUntil <= now) {
      this.failures.set(key, { count: 1, lockedUntil: 0 });
      return;
    }
    record.count += 1;
    if (record.count >= LOCK_AFTER_FAILURES) {
      record.lockedUntil = now + LOCK_MS;
      record.count = 0;
    }
  }

  /** recordSuccess —— 成功登录后清除失败记录 */
  recordSuccess(key: string): void {
    this.failures.delete(key);
  }

  /** _prune —— 定期清理过期桶与解锁记录（防止内存泄漏） */
  private _prune(now: number): void {
    if (this.buckets.size <= MAX_BUCKETS && this.failures.size <= MAX_BUCKETS) {
      return;
    }
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
    for (const [key, record] of this.failures) {
      // 未锁定（count-only）或锁定已过期：清理以释放内存
      if (record.lockedUntil === 0 || record.lockedUntil <= now) {
        this.failures.delete(key);
      }
    }
  }
}
