/**
 * ============================================================================
 * 模块：类型层 / 全站类型契约（assets/js/types.d.ts）
 * 职责：集中声明 window.SMSK 命名空间与跨文件共享的数据/服务契约类型。
 *       本文件是纯声明（.d.ts，不产出 JS、不参与运行），是"9 个全局脚本
 *       无模块化但强类型"的关键：所有 .ts 文件共享这里的全局类型。
 * 说明：各服务类/函数的具体实现分散在对应 .ts 中（全局可见），
 *       此处以 typeof 引用其真实签名，保证声明与实现永不脱钩。
 * ============================================================================
 */

/* ---------- 基础别名 ---------- */

/** LogLevel —— 统一日志级别（logger 工厂入参、SiteConfig.logLevel 取值域） */
type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** LogContext —— 结构化日志上下文（不拼接裸字符串；error 级另可传 Error） */
type LogContext = Record<string, unknown>;

/** Unbind —— 事件解绑函数（dom.on 的返回值，服务 destroy 时清理监听用） */
type Unbind = () => void;

/** NavState —— 主导航滚动收起状态机取值 */
type NavState = 'collapsed' | 'expanded';

/** AuthState —— localStorage 缓存的账号名（仅用于首屏渲染；会话令牌在 HttpOnly Cookie） */
interface AuthState {
  account: string;
}

/* ---------- 数据契约 ---------- */

/** BannerLink —— 轮播跳转链接（label 选填，href 必填） */
interface BannerLink {
  label?: string;
  href: string;
}

/** BannerSlide —— 首页轮播单张数据的四接口契约（与 site/index/data/banners.js 对应）
 *  title 必填；organizer/description 选填；link 选填（null 表示显式无链接） */
interface BannerSlide {
  organizer?: string;
  title: string;
  description?: string;
  link?: BannerLink | null;
}

/* ---------- 配置契约 ---------- */

/** BannerConfig —— 轮播行为配置（SiteConfig.banner） */
interface BannerConfig {
  intervalMs: number;
  autoplay: boolean;
}

/** NavCollapseConfig —— 导航收起行为配置（SiteConfig.navCollapse） */
interface NavCollapseConfig {
  durationMs: number;
}

/** RevealConfig —— 滚动逐层显现配置（SiteConfig.reveal）
 * durationMs：单元淡入上浮的单体过渡时长；staggerMs：同组单元逐个错开的步进 */
interface RevealConfig {
  durationMs: number;
  staggerMs: number;
}

/** SiteConfig —— 站点全局配置契约（site.config.ts 的产出物） */
interface SiteConfig {
  logLevel: LogLevel;
  banner: BannerConfig;
  navCollapse: NavCollapseConfig;
  reveal: RevealConfig;
  backtopThresholdPx: number;
}

/* ---------- 服务契约 ---------- */

/** Logger —— 统一日志器（createLogger 的产出物，全站唯一日志出口） */
interface Logger {
  debug(scope: string, msg: string, ctx?: LogContext): void;
  info(scope: string, msg: string, ctx?: LogContext): void;
  warn(scope: string, msg: string, ctx?: LogContext): void;
  error(scope: string, msg: string, ctx?: LogContext | Error): void;
}

/** ServiceLifecycle —— 各服务的统一生命周期（幂等 start / 可重入 destroy） */
interface ServiceLifecycle {
  start(): void;
  destroy(): void;
}

/** NavServiceApi —— 导航服务对外接口（createNavService 的产出物） */
interface NavServiceApi {
  highlight(): void;
  bindMobileToggle(): void;
}

/** AuthApi —— 登录态助手（auth.service.ts 挂载到 window.SMSK.auth，供页面脚本调用） */
interface AuthApi {
  isLoggedin(): boolean;
  getAccount(): string;
  save(state: AuthState): void;
  logout(): void;
}

/** AvatarApi —— 头像能力（avatar.service.ts 挂载到 window.SMSK.avatar，内容页加载） */
interface AvatarApi {
  /** 拉取当前登录用户头像，返回可用的 objectURL（无头像/失败返回 null） */
  load(bustCache?: boolean): Promise<string | null>;
  /** 把已加载的头像图替换进页头默认字母头像（未登录/未加载则不动） */
  enhance(): void;
  /** 打开"更改头像"编辑器（文件选择 → 圆形裁剪 → 上传） */
  openEditor(): void;
  /** 以给定图片文件直接进入编辑器（openEditor 的内部入口，供自动化测试） */
  editFile(file: File): void;
}

/** AppHandle —— main.ts 装配完成后的运行时句柄（调试/销毁入口） */
interface AppHandle {
  logger: Logger;
  services: {
    nav: NavServiceApi;
    navCollapse: ServiceLifecycle;
    topbar: ServiceLifecycle;
    banner: ServiceLifecycle;
    auth: ServiceLifecycle;
    reveal: ServiceLifecycle;
    backtop: ServiceLifecycle;
  };
}

/* ---------- 命名空间契约 ---------- */

/** SMSKNamespace —— window.SMSK 的完整形态
 *  各成员由对应 .ts 文件按加载顺序挂载；CONFIG/DATA_BANNERS/app 为数据/句柄，
 *  其余为工厂与纯函数（typeof 直接引用实现处签名，改实现即改契约）。 */
interface SMSKNamespace {
  /** 站点配置（config/site.config.ts 挂载） */
  CONFIG?: SiteConfig;
  /** 首页轮播数据（data/banners.js 挂载；仅作为 API 不可用时的静态兜底） */
  DATA_BANNERS?: BannerSlide[];
  /** 自定义异常（infrastructure/errors.ts 挂载） */
  ConfigError: typeof ConfigError;
  DomError: typeof DomError;
  /** API 基址与鉴权请求（infrastructure/api.ts 挂载） */
  apiUrl: typeof apiUrl;
  authFetch: typeof authFetch;
  isSafeHref: typeof isSafeHref;
  CONTRACTS: {
    readonly accountPattern: RegExp;
    readonly passwordMin: number;
    readonly passwordMax: number;
    readonly emailPattern: RegExp;
  };
  /** DOM 工具（infrastructure/dom.ts 挂载） */
  qs: typeof qs;
  qsa: typeof qsa;
  on: typeof on;
  /** 日志（infrastructure/logger.ts 挂载） */
  createLogger: typeof createLogger;
  /** 轮播（index/assets/banner.service.ts，仅首页加载；main.ts 对未加载页降级空实现） */
  nextIndex: typeof nextIndex;
  validateBannerSlides: typeof validateBannerSlides;
  fetchBanners?: typeof fetchBanners;
  createBannerService?: typeof createBannerService;
  /** 导航（services/nav.service.ts 挂载） */
  createNavService: typeof createNavService;
  /** 导航收起（services/nav-collapse.service.ts 挂载） */
  resolveNavState: typeof resolveNavState;
  createNavCollapseService: typeof createNavCollapseService;
  /** 顶部欢迎条一次性收起（services/topbar.service.ts 挂载） */
  createTopbarService: typeof createTopbarService;
  /** 返回顶部（services/backtop.service.ts 挂载） */
  createBacktopService: typeof createBacktopService;
  /** 滚动逐层显现（services/reveal.service.ts 挂载；main.ts 对未加载页降级空实现） */
  createRevealService?: typeof createRevealService;
  /** 登录态（user/assets/auth.service.ts，全站内容页加载；main.ts 对未加载页降级空实现） */
  validateCredential: typeof validateCredential;
  createAuthService?: typeof createAuthService;
  auth?: AuthApi;
  /** 头像（user/assets/avatar.service.ts，内容页先于 auth.service 加载；可选降级） */
  avatar?: AvatarApi;
  /** 运行时句柄（main.ts 装配完成后挂载） */
  app?: AppHandle;
}

/** window.SMSK 声明为可选：各成员按脚本加载顺序渐进挂载，
 *  读取侧（如 CONFIG）因此拿到 SiteConfig | undefined，交由边界校验处置。 */
interface Window {
  SMSK?: SMSKNamespace;
}

/** 裸名 SMSK 与 window.SMSK 同体（全局对象属性）。
 *  声明为必有：文件内部经各自的守卫行（window.SMSK = window.SMSK || ...）
 *  初始化后使用，读取侧不再需要非空断言。 */
declare var SMSK: SMSKNamespace;
