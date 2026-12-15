/**
 * ============================================================================
 * 模块：API 板块 / 管理员控制器（server/src/api/administrator/administrator.controller.ts）
 * 职责：/api/administrator 的路由分发、DTO 入参、管理员 Cookie 会话签发与 CSRF。
 *       登录/注册响应不再返回令牌；Cookie 来源的写请求校验 X-CSRF-Token；
 *       登出清除 Cookie。
 * 依赖：administrator.service / administrator.dto / user.service / common/*。
 * ============================================================================
 */
import {
  Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Inject, Post, Put, Req, Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { assertCsrf } from '../../common/controller-auth';
import { ADMIN_COOKIE, clearSessionCookies, setSessionCookies } from '../../common/cookies';
import { extractSessionToken } from '../../common/request-auth';
import { ServerConfig } from '../../config/configuration';
import { UserService } from '../user/user.service';
import {
  AdministratorSigninDto, ChangeAdministratorPasswordDto, CreateAdministratorDto,
  ResetUserPasswordDto,
} from './administrator.dto';
import { AdministratorPublic, AdministratorService } from './administrator.service';

/**
 * AdministratorController —— 管理员账号接口
 * 路由：POST signin|signout|accounts|reset-user-password；GET me|accounts；
 *       PUT password。
 */
@Controller('api/administrator')
export class AdministratorController {
  constructor(
    private readonly administratorService: AdministratorService,
    private readonly userService: UserService,
    @Inject('APP_CONFIG') private readonly config: ServerConfig,
  ) {}

  /** POST /api/administrator/signin —— 登录成功签管理员 Cookie */
  @Post('signin')
  @HttpCode(HttpStatus.OK)
  async signin(
    @Body() dto: AdministratorSigninDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ success: boolean; account: string }> {
    const result = await this.administratorService.signin(
      dto.account, dto.password, req.ip || 'unknown',
    );
    setSessionCookies(
      req, res, ADMIN_COOKIE, result.token, result.csrf, this.config.isProduction,
    );
    return { success: true, account: result.account };
  }

  /** POST /api/administrator/signout —— 删除会话并清 Cookie */
  @Post('signout')
  @HttpCode(HttpStatus.OK)
  signout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): { success: boolean } {
    const { token, fromCookie } = extractSessionToken(req, ADMIN_COOKIE.session);
    if (token) {
      try {
        const session = this.administratorService.requireSession(token);
        assertCsrf(req, fromCookie, session.csrf);
        this.administratorService.signout(token);
      } catch (error) {
        if (error instanceof ForbiddenException) { throw error; }
      }
    }
    clearSessionCookies(req, res, ADMIN_COOKIE, this.config.isProduction);
    return { success: true };
  }

  /** GET /api/administrator/me —— 管理员会话校验；失效时清 Cookie */
  @Get('me')
  me(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): { account: string } {
    try {
      return { account: this._authorize(req).account };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        clearSessionCookies(req, res, ADMIN_COOKIE, this.config.isProduction);
      }
      throw error;
    }
  }

  /** PUT /api/administrator/password —— 管理员修改自己的口令 */
  @Put('password')
  changePassword(
    @Body() dto: ChangeAdministratorPasswordDto,
    @Req() req: Request,
  ): Promise<{ success: boolean }> {
    const { token } = this._authorize(req);
    return this.administratorService.changePassword(
      token, dto.oldPassword, dto.newPassword,
    );
  }

  /** GET /api/administrator/accounts —— 管理员列表（不含哈希） */
  @Get('accounts')
  listAccounts(@Req() req: Request): AdministratorPublic[] {
    return this.administratorService.listAdministrators(this._authorize(req).token);
  }

  /** POST /api/administrator/accounts —— 新建管理员（Cookie 来源需 CSRF） */
  @Post('accounts')
  @HttpCode(HttpStatus.OK)
  createAccount(
    @Body() dto: CreateAdministratorDto,
    @Req() req: Request,
  ): Promise<{ created: boolean; account: string }> {
    return this.administratorService.createAdministrator(
      this._authorize(req).token, dto.account, dto.password,
    );
  }

  /** POST /api/administrator/reset-user-password —— 重置普通用户口令 */
  @Post('reset-user-password')
  @HttpCode(HttpStatus.OK)
  async resetUserPassword(
    @Body() dto: ResetUserPasswordDto,
    @Req() req: Request,
  ): Promise<{ success: boolean }> {
    this._authorize(req);
    return this.userService.resetPasswordByAdmin(dto.account, dto.newPassword);
  }

  /**
   * _authorize —— Bearer 或管理员 Cookie；Cookie 写请求校验 CSRF
   */
  private _authorize(req: Request): { token: string; account: string } {
    const { token, fromCookie } = extractSessionToken(req, ADMIN_COOKIE.session);
    if (!token) {
      throw new UnauthorizedException('请先登录管理员账号');
    }
    const session = this.administratorService.requireSession(token);
    assertCsrf(req, fromCookie, session.csrf);
    return { token, account: session.account };
  }
}
