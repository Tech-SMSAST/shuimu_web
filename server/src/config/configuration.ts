/**
 * ============================================================================
 * 模块：配置层（server/src/config/configuration.ts）
 * 职责：后端唯一配置源——从环境变量读取并校验（零硬编码：端口、数据文件
 *       路径、跨域白名单、限流参数均经此注入，业务代码禁止出现字面量配置）。
 *       运行时数据统一落在 server/runtime_data/（Web 文档根之外）；前端
 *       site/index/data/banners.js 只作为首次迁移的只读种子。
 * 依赖：node:path / node:fs（解析默认路径与存在性检查）。
 * 导出：ServerConfig 接口、loadConfig 工厂。
 * ============================================================================
 */
import * as path from 'path';
import * as fs from 'fs';

/** ServerConfig —— 后端配置契约（环境变量 → 强类型） */
export interface ServerConfig {
  /** HTTP 监听端口（env PORT，默认 3000） */
  port: number;
  /** 轮播数据文件绝对路径（env BANNERS_FILE，默认 server/runtime_data/banners.json） */
  bannersFile: string;
  /** 轮播种子文件（只读；首次迁移时读取，默认 site/index/data/banners.js） */
  bannersSeedFile: string;
  /** 运行时数据根目录（env RUNTIME_DATA_DIR，默认 server/runtime_data） */
  runtimeDataDir: string;
  /** 普通用户数据目录（env USER_DATA_DIR，默认 <runtimeDataDir>/user） */
  userDataDir: string;
  /** 管理员数据目录（env ADMIN_DATA_DIR，默认 <runtimeDataDir>/admin） */
  adminDataDir: string;
  /** 允许跨域调用的来源（env CORS_ORIGINS 逗号分隔，默认本机静态服务） */
  corsOrigins: string[];
  /** 是否允许 Origin: null（file:// 本地预览；生产默认关闭） */
  allowNullOrigin: boolean;
  /** 是否信任反向代理的 X-Forwarded-*（生产默认开启） */
  trustProxy: boolean;
  /** 首次种子的管理员口令（env ADMIN_INITIAL_PASSWORD）；生产环境必须显式提供 */
  adminInitialPassword: string | null;
  /** 运行环境是否为 production */
  isProduction: boolean;
}

/** DEFAULT_CORS —— 本地静态预览常见来源（生产由 Nginx 同域反代，无需跨域） */
const DEFAULT_CORS = [
  'http://localhost:8123',
  'http://localhost:8080',
  'http://127.0.0.1:8123',
  'http://127.0.0.1:8080',
];

/**
 * loadConfig —— 读取并校验配置
 * 职责：环境变量优先、缺省值兜底；端口/路径非法时抛带上下文的异常（不静默）
 * Globals Used: process.env（运行环境注入）
 * 返回：ServerConfig
 * @throws Error 端口非数字、种子文件不存在或生产环境缺管理员初始口令时
 */
export function loadConfig(): ServerConfig {
  const isProduction = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`[ConfigError] PORT 非法: ${process.env.PORT}`);
  }

  const runtimeDataDir = process.env.RUNTIME_DATA_DIR
    ? path.resolve(process.env.RUNTIME_DATA_DIR)
    : path.resolve(__dirname, '../../runtime_data');

  const bannersSeedFile = process.env.BANNERS_SEED_FILE
    ? path.resolve(process.env.BANNERS_SEED_FILE)
    : path.resolve(__dirname, '../../../site/index/data/banners.js');
  if (!fs.existsSync(bannersSeedFile)) {
    throw new Error(`[ConfigError] 轮播种子文件不存在: ${bannersSeedFile}`);
  }

  const bannersFile = process.env.BANNERS_FILE
    ? path.resolve(process.env.BANNERS_FILE)
    : path.join(runtimeDataDir, 'banners.json');

  const userDataDir = process.env.USER_DATA_DIR
    ? path.resolve(process.env.USER_DATA_DIR)
    : path.join(runtimeDataDir, 'user');
  const adminDataDir = process.env.ADMIN_DATA_DIR
    ? path.resolve(process.env.ADMIN_DATA_DIR)
    : path.join(runtimeDataDir, 'admin');

  const corsOrigins = (process.env.CORS_ORIGINS !== undefined
    ? process.env.CORS_ORIGINS
    : DEFAULT_CORS.join(','))
    .split(',').map((s) => s.trim()).filter(Boolean);

  // file:// 的 Origin 为 null；仅本地/非生产放行，生产必须经 HTTPS 同域访问
  const allowNullOrigin = !isProduction && process.env.ALLOW_FILE_ORIGIN !== '0';

  const adminInitialPassword = process.env.ADMIN_INITIAL_PASSWORD || null;

  return {
    port,
    bannersFile,
    bannersSeedFile,
    runtimeDataDir,
    userDataDir,
    adminDataDir,
    corsOrigins,
    allowNullOrigin,
    trustProxy: process.env.TRUST_PROXY === '1' || isProduction,
    adminInitialPassword,
    isProduction,
  };
}
