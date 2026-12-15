/**
 * ============================================================================
 * 模块：公共层 / 口令哈希（server/src/common/password.ts）
 * 职责：全站唯一的口令哈希实现（Node 内置 scrypt，零第三方依赖）。
 *       请求路径一律使用异步版本（不阻塞事件循环），仅首次种子这类一次性
 *       同步场景允许使用 hashPasswordSync。
 * 依赖：node:crypto / node:util。
 * ============================================================================
 */
import { randomBytes, scrypt as scryptCallback, scryptSync, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

/** scryptAsync —— promisify 后的 scrypt（参数与回调版一致） */
const scryptAsync = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

/** KEY_LENGTH —— 输出哈希字节数（64 字节，hex 落盘） */
const KEY_LENGTH = 64;

/** DUMMY_SALT —— 防用户枚举用的固定盐（账号不存在时也执行等价开销） */
const DUMMY_SALT = '00000000000000000000000000000000';

/** newSalt —— 每条凭据独立随机盐（16 字节 hex） */
export function newSalt(): string {
  return randomBytes(16).toString('hex');
}

/**
 * hashPassword —— 异步加盐哈希
 * @param password 明文口令
 * @param salt 盐（缺省生成新盐）
 * @returns hex 哈希
 */
export async function hashPassword(password: string, salt: string = newSalt()): Promise<string> {
  const derived = await scryptAsync(password, salt, KEY_LENGTH);
  return derived.toString('hex');
}

/** hashPasswordSync —— 同步加盐哈希（仅用于一次性种子，禁止在请求路径调用） */
export function hashPasswordSync(password: string, salt: string = newSalt()): string {
  return scryptSync(password, salt, KEY_LENGTH).toString('hex');
}

/**
 * verifyPassword —— 常数时间校验
 * @returns 匹配返回 true；长度不一致或内容不同返回 false
 */
export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string,
): Promise<boolean> {
  const actual = Buffer.from(await hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * burnPassword —— 账号不存在时执行一次等价哈希
 * 职责：把"账号不存在"与"密码错误"的响应时间拉平，避免时序侧信道枚举账号。
 */
export async function burnPassword(password: string): Promise<void> {
  await hashPassword(password, DUMMY_SALT);
}
