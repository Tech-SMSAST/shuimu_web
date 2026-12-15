/**
 * ============================================================================
 * 模块：API 板块 / 轮播内容服务（server/src/api/banners/banners.service.ts）
 * 职责：轮播内容的读取与保存；保存时做归一化后的二次校验（trim 后不得为空、
 *       跳转协议必须安全），避免写出前端契约判为非法的数据。
 * 依赖：@nestjs/common（异常/Logger）；BANNER_SLIDES_REPOSITORY；request-auth。
 * ============================================================================
 */
import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { isSafeHref } from '../../common/request-auth';
import { BANNER_SLIDES_REPOSITORY, BannerSlideRecord } from './banners.repository';

/**
 * BannersService —— 轮播内容业务服务
 * 生命周期：Nest DI 单例。
 */
@Injectable()
export class BannersService {
  private readonly logger = new Logger('BannersService');

  constructor(
    @Inject(BANNER_SLIDES_REPOSITORY)
    private readonly repository: {
      read(): BannerSlideRecord[];
      write(slides: BannerSlideRecord[]): void;
    },
  ) {}

  /** getSlides —— 读取全部轮播数据 */
  getSlides(): BannerSlideRecord[] {
    return this.repository.read();
  }

  /**
   * saveSlides —— 归一化 → 复验 → 写回
   * @throws BadRequestException 标题为空或链接协议不安全
   */
  saveSlides(slides: BannerSlideRecord[]): BannerSlideRecord[] {
    const normalized = slides.map((s, index) => {
      const title = (s.title || '').trim();
      if (!title) {
        throw new BadRequestException(`第 ${index + 1} 张的标题不能为空`);
      }
      let link: { label?: string; href: string } | null = null;
      if (s.link && (s.link.href || '').trim()) {
        const href = s.link.href.trim();
        if (!isSafeHref(href)) {
          throw new BadRequestException(
            `第 ${index + 1} 张的跳转链接仅支持 http(s) 或站内相对路径`,
          );
        }
        link = { label: this.blankToUndefined(s.link.label), href };
      }
      return {
        organizer: this.blankToUndefined(s.organizer),
        title,
        description: this.blankToUndefined(s.description),
        link,
      };
    });
    this.repository.write(normalized);
    this.logger.log(`轮播内容已保存（${normalized.length} 张）`);
    return normalized;
  }

  /** blankToUndefined —— 空串/纯空白归一为 undefined */
  private blankToUndefined(v?: string): string | undefined {
    const t = (v || '').trim();
    return t ? t : undefined;
  }
}
