/**
 * ============================================================================
 * 模块：API 板块 / 轮播内容控制器（server/src/api/banners/banners.controller.ts）
 * 职责：/api/banners 的路由分发、DTO 入参与管理员 Bearer 令牌校验。
 *       GET 公开读取；PUT 需要管理员令牌（Authorization: Bearer）。
 * 依赖：banners.service / update-banners.dto / administrator.service / request-auth。
 * ============================================================================
 */
import { Body, Controller, Get, Put, Req, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { assertCsrf } from '../../common/controller-auth';
import { ADMIN_COOKIE } from '../../common/cookies';
import { extractSessionToken } from '../../common/request-auth';
import { AdministratorService } from '../administrator/administrator.service';
import { BannersService } from './banners.service';
import { UpdateBannersDto } from './update-banners.dto';

/**
 * BannersController —— 轮播内容接口
 * 路由：GET /api/banners（公开）；PUT /api/banners（管理员）。
 */
@Controller('api/banners')
export class BannersController {
  constructor(
    private readonly bannersService: BannersService,
    private readonly administratorService: AdministratorService,
  ) {}

  /** GET /api/banners —— 当前轮播数据 { slides: [...] }（公开） */
  @Get()
  getSlides(): { slides: ReturnType<BannersService['getSlides']> } {
    return { slides: this.bannersService.getSlides() };
  }

  /** PUT /api/banners —— 管理员 Bearer/Cookie + CSRF 校验后保存 */
  @Put()
  saveSlides(
    @Body() dto: UpdateBannersDto,
    @Req() req: Request,
  ): {
    saved: boolean;
    count: number;
    slides: ReturnType<BannersService['saveSlides']>;
  } {
    const { token, fromCookie } = extractSessionToken(req, ADMIN_COOKIE.session);
    if (!token) {
      throw new UnauthorizedException('需要管理员登录后才能执行此操作');
    }
    const session = this.administratorService.requireValidToken(token);
    assertCsrf(req, fromCookie, session.csrf);
    const slides = this.bannersService.saveSlides(dto.slides);
    return { saved: true, count: slides.length, slides };
  }
}
