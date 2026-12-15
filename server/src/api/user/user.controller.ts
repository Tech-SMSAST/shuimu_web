/**
 * ============================================================================
 * 模块：API 板块 / 用户控制器（server/src/api/user/user.controller.ts）
 * 职责：/api/user 的路由分发、DTO 入参、Cookie 会话签发与 CSRF 校验。
 *       - 登录/注册：签发 HttpOnly 会话 Cookie + 可读 CSRF Cookie，响应体不再
 *         返回令牌（避免 JS 可读/进入日志）；
 *       - 其余接口：Bearer 优先（脚本/测试），否则 HttpOnly Cookie；Cookie 来源
 *         的写请求必须带 X-CSRF-Token；
 *       - 登出：删除会话并清 Cookie。
 * 依赖：user.service / user.dto / common/{cookies,request-auth,controller-auth}。
 * ============================================================================
 */
import {
  Body, Controller, Delete, ForbiddenException, Get, Header, HttpCode, HttpStatus, Inject, Post,
  Put, Req, Res, StreamableFile, UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { assertCsrf } from '../../common/controller-auth';
import { clearSessionCookies, setSessionCookies, USER_COOKIE } from '../../common/cookies';
import { extractSessionToken } from '../../common/request-auth';
import { ServerConfig } from '../../config/configuration';
import {
  ChangePasswordDto, DeleteAccountDto, SigninDto, SignupDto, UpdateAvatarDto, UpdateProfileDto,
} from './user.dto';
import { UserExport, UserService } from './user.service';
import { UserProfile } from './user.repository';

/**
 * UserController —— 普通用户账号接口
 * 路由：POST /api/user/signup|signin|signout；GET /api/user/me|avatar|profile|export；
 *       PUT /api/user/avatar|profile|password；DELETE /api/user/account。
 */
@Controller('api/user')
export class UserController {
  constructor(
    private readonly userService: UserService,
    @Inject('APP_CONFIG') private readonly config: ServerConfig,
  ) {}

  /** POST /api/user/signup —— 注册成功即登录：签 Cookie，响应只返回账号 */
  @Post('signup')
  @HttpCode(HttpStatus.OK)
  async signup(
    @Body() dto: SignupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ saved: boolean; account: string }> {
    const result = await this.userService.signup(dto.account, dto.password, req.ip || 'unknown');
    setSessionCookies(
      req, res, USER_COOKIE, result.token, result.csrf, this.config.isProduction,
    );
    return { saved: true, account: result.account };
  }

  /** POST /api/user/signin —— 登录成功签 Cookie，响应只返回账号 */
  @Post('signin')
  @HttpCode(HttpStatus.OK)
  async signin(
    @Body() dto: SigninDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ success: boolean; account: string }> {
    const result = await this.userService.signin(dto.account, dto.password, req.ip || 'unknown');
    setSessionCookies(
      req, res, USER_COOKIE, result.token, result.csrf, this.config.isProduction,
    );
    return { success: true, account: result.account };
  }

  /** POST /api/user/signout —— 删除会话并清除 Cookie */
  @Post('signout')
  @HttpCode(HttpStatus.OK)
  signout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): { success: boolean } {
    const { token, fromCookie } = extractSessionToken(req, USER_COOKIE.session);
    if (token) {
      try {
        const session = this.userService.requireSession(token);
        assertCsrf(req, fromCookie, session.csrf);
        this.userService.signout(token);
      } catch (error) {
        // CSRF 失败必须拒绝；令牌过期等情况仍允许完成登出并清 Cookie
        if (error instanceof ForbiddenException) { throw error; }
      }
    }
    clearSessionCookies(req, res, USER_COOKIE, this.config.isProduction);
    return { success: true };
  }

  /** GET /api/user/me —— 会话有效性校验（Cookie 或 Bearer）；失效时清 Cookie */
  @Get('me')
  me(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): { account: string } {
    try {
      return { account: this._authorize(req).account };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        clearSessionCookies(req, res, USER_COOKIE, this.config.isProduction);
      }
      throw error;
    }
  }

  /** GET /api/user/avatar —— 本人头像字节（ETag + private 缓存） */
  @Get('avatar')
  getAvatar(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): StreamableFile | void {
    const { token } = this._authorize(req);
    const { data, mime, etag } = this.userService.getAvatar(token);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=300, must-revalidate');
    const incoming = req.headers['if-none-match'];
    if (typeof incoming === 'string' && incoming.trim() === etag) {
      res.status(HttpStatus.NOT_MODIFIED);
      return;
    }
    return new StreamableFile(data, { type: mime });
  }

  /** PUT /api/user/avatar —— 更新本人头像（Cookie 来源需 CSRF） */
  @Put('avatar')
  saveAvatar(
    @Body() dto: UpdateAvatarDto,
    @Req() req: Request,
  ): { saved: boolean } {
    const { token } = this._authorize(req);
    return this.userService.saveAvatar(token, dto.image);
  }

  /** GET /api/user/profile —— 读取本人资料 */
  @Get('profile')
  getProfile(@Req() req: Request): { account: string; profile: UserProfile | null } {
    const { token } = this._authorize(req);
    return this.userService.getProfile(token);
  }

  /** PUT /api/user/profile —— 保存本人资料（Cookie 来源需 CSRF） */
  @Put('profile')
  saveProfile(
    @Body() dto: UpdateProfileDto,
    @Req() req: Request,
  ): { saved: boolean } {
    const { token } = this._authorize(req);
    return this.userService.saveProfile(token, {
      name: dto.name, email: dto.email, studentId: dto.studentId, bio: dto.bio,
    });
  }

  /** PUT /api/user/password —— 修改口令（Cookie 来源需 CSRF） */
  @Put('password')
  changePassword(
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ): Promise<{ success: boolean }> {
    const { token } = this._authorize(req);
    return this.userService.changePassword(token, dto.oldPassword, dto.newPassword);
  }

  /** DELETE /api/user/account —— 注销账号（Cookie 来源需 CSRF） */
  @Delete('account')
  deleteAccount(
    @Body() dto: DeleteAccountDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ deleted: boolean }> {
    const { token } = this._authorize(req);
    return this.userService.deleteAccount(token, dto.password).then((result) => {
      clearSessionCookies(req, res, USER_COOKIE, this.config.isProduction);
      return result;
    });
  }

  /** GET /api/user/export —— 导出本人账号与资料 */
  @Get('export')
  @Header('Cache-Control', 'no-store')
  exportAccount(@Req() req: Request): UserExport {
    return this.userService.exportAccount(this._authorize(req).token);
  }

  /**
   * _authorize —— 统一鉴权：Bearer 或 HttpOnly Cookie；Cookie 写请求校验 CSRF
   * @returns 令牌与账号
   */
  private _authorize(req: Request): { token: string; account: string } {
    const { token, fromCookie } = extractSessionToken(req, USER_COOKIE.session);
    if (!token) {
      throw new UnauthorizedException('请先登录');
    }
    const session = this.userService.requireSession(token);
    assertCsrf(req, fromCookie, session.csrf);
    return { token, account: session.account };
  }
}
