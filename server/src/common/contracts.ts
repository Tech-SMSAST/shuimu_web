/**
 * ============================================================================
 * 模块：公共层 / 业务契约常量（server/src/common/contracts.ts）
 * 职责：账号、口令、邮箱等前后端共用的格式规则的唯一后端来源；DTO 与
 *       service 均引用此处，避免规则在多处复制后漂移。
 * ============================================================================
 */

/** ACCOUNT_PATTERN —— 4~30 位字母或数字（同时是目录名安全线） */
export const ACCOUNT_PATTERN = /^[A-Za-z0-9]{4,30}$/;

/** ACCOUNT_MESSAGE —— 账号格式错误的统一文案 */
export const ACCOUNT_MESSAGE = '账号须为 4~30 位字母或数字';

/** PASSWORD_MIN_LENGTH / PASSWORD_MAX_LENGTH —— 口令长度边界 */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;

/** PASSWORD_MESSAGE —— 口令长度错误的统一文案 */
export const PASSWORD_MESSAGE = `密码长度须为 ${PASSWORD_MIN_LENGTH}~${PASSWORD_MAX_LENGTH} 位`;

/** EMAIL_PATTERN —— 资料邮箱格式（空串由调用方放行=清空） */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** PROFILE_LIMITS —— 资料字段长度上限（与前端表单一致） */
export const PROFILE_LIMITS = {
  name: 30,
  email: 120,
  studentId: 20,
  bio: 500,
} as const;
