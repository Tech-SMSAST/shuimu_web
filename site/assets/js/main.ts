/**
 * ============================================================================
 * 模块：组装根（assets/js/main.ts）—— Composition Root
 * 职责：读取 SiteConfig → 校验 → 创建统一 Logger → 依当前页面装配
 *       所需服务（导航/导航收起/轮播/返回顶部）并启动；全站唯一装配点。
 * 加载依赖顺序（HTML 中 script 引入顺序，缺一不可）：
 *   assets/js: config/site.config.js → infrastructure/errors.js
 *   → infrastructure/dom.js → infrastructure/api.js → infrastructure/logger.js
 *   → services/nav.service.js → services/nav-collapse.service.js
 *   → services/topbar.service.js → services/backtop.service.js
 *   → services/reveal.service.js
 *   → 各内容页另载 user/assets/auth.service.js（登录态，全站内容页）
 *   → 首页另载 index/assets/banner.service.js（板块专属）
 *     与 data/banners.js（轮播数据）→ 本文件
 * Globals Used: window.SMSK.CONFIG（配置层注入）、document（DOM 根）
 * 挂载：window.SMSK.app（运行时句柄：logger 与服务实例，便于调试/销毁）
 * ============================================================================
 */
window.SMSK = window.SMSK || ({} as SMSKNamespace);

/**
 * validateConfig —— 配置契约校验（输入边界验证）
 * 职责：逐字段校验 SiteConfig，违约立即抛 ConfigError（带字段与实际值）；
 *       断言签名（asserts）使调用方在通过校验后获得类型收窄。
 * Globals Used: 无
 * Calls: SMSK.ConfigError
 * @param cfg 待校验配置（可能缺失/非法，运行时来源不受编译期约束）
 * @throws SMSK.ConfigError 任一契约字段非法时
 */
function validateConfig(cfg: SiteConfig | null | undefined): asserts cfg is SiteConfig {
  const levels: readonly LogLevel[] = ['debug', 'info', 'warn', 'error'];
  if (!cfg || levels.indexOf(cfg.logLevel) < 0) {
    throw new SMSK.ConfigError('logLevel', cfg && cfg.logLevel);
  }
  if (!cfg.banner || typeof cfg.banner.intervalMs !== 'number' ||
      cfg.banner.intervalMs <= 0) {
    throw new SMSK.ConfigError('banner.intervalMs', cfg && cfg.banner);
  }
  if (!cfg.navCollapse || typeof cfg.navCollapse.durationMs !== 'number' ||
      cfg.navCollapse.durationMs <= 0) {
    throw new SMSK.ConfigError('navCollapse.durationMs', cfg && cfg.navCollapse);
  }
  if (typeof cfg.backtopThresholdPx !== 'number' || cfg.backtopThresholdPx < 0) {
    throw new SMSK.ConfigError('backtopThresholdPx', cfg && cfg.backtopThresholdPx);
  }
  if (!cfg.reveal || typeof cfg.reveal.durationMs !== 'number' ||
      cfg.reveal.durationMs <= 0 || typeof cfg.reveal.staggerMs !== 'number' ||
      cfg.reveal.staggerMs < 0) {
    throw new SMSK.ConfigError('reveal', cfg && cfg.reveal);
  }
}

/**
 * bootstrap —— 应用装配与启动入口
 * 职责：校验配置 → 建日志器 → 装配导航/导航收起/轮播/返回顶部四个服务并启动
 * Globals Used: window.SMSK.CONFIG、document.body（data-page 页面标识）
 * Calls: SMSK.createLogger / createBannerService / createNavService /
 *        createNavCollapseService / createAuthService / createBacktopService /
 *        validateConfig
 */
function bootstrap(): void {
  const cfg = window.SMSK.CONFIG;
  validateConfig(cfg);
  const logger = SMSK.createLogger(cfg.logLevel);

  const pageId = document.body.getAttribute('data-page') || 'index';

  /** emptyLifecycle —— 服务不可用时的空实现（降级不中断其余装配） */
  function emptyLifecycle(): ServiceLifecycle {
    return { start: function () {}, destroy: function () {} };
  }

  /** safeCreate —— 工厂调用守卫：单服务失败只记录，不阻断后续服务 */
  function safeCreate<T>(name: string, factory: () => T, fallback: T): T {
    try {
      return factory();
    } catch (e: unknown) {
      logger.error(name, '服务装配失败，已降级',
        { error: e instanceof Error ? e.message : String(e) });
      return fallback;
    }
  }

  // 导航服务：全站必备（缺失时降级，避免首页登录态等服务全部失效）
  const navService = safeCreate<NavServiceApi>('nav', function () {
    const service = SMSK.createNavService(SMSK.qs('#nav-list'), pageId, logger);
    service.highlight();
    service.bindMobileToggle();
    return service;
  }, {
    highlight: function (): void {},
    bindMobileToggle: function (): void {},
  });

  // 导航收起服务：下滑收起/上滑展开（仅桌面端，工厂内部自判）
  const navCollapseService = safeCreate<ServiceLifecycle>('nav-collapse', function () {
    const service = SMSK.createNavCollapseService(SMSK.qs('.mainnav'), cfg.navCollapse, logger);
    service.start();
    return service;
  }, emptyLifecycle());

  // 顶部欢迎条：一次性收起服务
  const topbarService = safeCreate<ServiceLifecycle>('topbar', function () {
    const service = SMSK.createTopbarService(SMSK.qs('.topbar'), logger);
    service.start();
    return service;
  }, emptyLifecycle());

  // 轮播：首页专属。优先 GET /api/banners；失败回退 data/banners.js。
  // 任一数据源非法都只降级轮播本身，不影响登录态/导航/动画。
  let realBanner: ServiceLifecycle | null = null;
  const bannerHolder: ServiceLifecycle = {
    start: function (): void { if (realBanner) { realBanner.start(); } },
    destroy: function (): void { if (realBanner) { realBanner.destroy(); } },
  };
  const startBannerWith = function (slides: unknown, isFallback: boolean): void {
    try {
      realBanner = SMSK.createBannerService
        ? SMSK.createBannerService(SMSK.qs('.banner'), cfg.banner, logger, slides)
        : emptyLifecycle();
      realBanner.start();
    } catch (e: unknown) {
      if (!isFallback && window.SMSK.DATA_BANNERS) {
        logger.warn('banner', '接口数据非法，回退静态数据');
        startBannerWith(window.SMSK.DATA_BANNERS, true);
        return;
      }
      logger.error('banner', '轮播数据不可用，已跳过',
        { error: e instanceof Error ? e.message : String(e) });
    }
  };
  if (SMSK.fetchBanners) {
    SMSK.fetchBanners()
      .then(function (slides: unknown): void { startBannerWith(slides, false); })
      .catch(function (e: unknown): void {
        logger.warn('banner', '轮播接口不可用，回退静态数据',
          { error: e instanceof Error ? e.message : String(e) });
        startBannerWith(window.SMSK.DATA_BANNERS || [], true);
      });
  } else {
    startBannerWith(window.SMSK.DATA_BANNERS || [], true);
  }

  // 登录态：user 板块专属服务，未加载该服务的页面降级
  const authService = safeCreate<ServiceLifecycle>('auth', function () {
    if (!SMSK.createAuthService) { return emptyLifecycle(); }
    const service = SMSK.createAuthService(SMSK.qs('.header-tools'), logger);
    service.start();
    return service;
  }, emptyLifecycle());

  // 逐层显现
  const revealService = safeCreate<ServiceLifecycle>('reveal', function () {
    if (!SMSK.createRevealService) { return emptyLifecycle(); }
    const service = SMSK.createRevealService(cfg.reveal, logger);
    service.start();
    return service;
  }, emptyLifecycle());

  const backtopService = safeCreate<ServiceLifecycle>('backtop', function () {
    const service = SMSK.createBacktopService(SMSK.qs('.backtop'), cfg.backtopThresholdPx, logger);
    service.start();
    return service;
  }, emptyLifecycle());

  window.SMSK.app = {
    logger: logger,
    services: {
      nav: navService,
      navCollapse: navCollapseService,
      topbar: topbarService,
      banner: bannerHolder,
      auth: authService,
      reveal: revealService,
      backtop: backtopService
    }
  };
  logger.info('app', '页面服务装配完成', { page: pageId });
}

// DOM 就绪即装配（兼容脚本置于 head(defer) 或 body 末尾两种引入方式）
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
