/**
 * ============================================================================
 * 模块：API 板块 / 管理员 DTO（server/src/api/administrator/administrator.dto.ts）
 * 职责：定义 /api/administrator 各接口的入参契约（class-validator 强类型校验）。
 *       管理员无公开注册接口；新建管理员、改密、重置用户口令均需管理员 Bearer
 *       令牌（由控制器从 Authorization 头提取，不在 DTO 中）。
 * 依赖：class-validator；common/contracts。
 * ============================================================================
 */
import { IsNotEmpty, IsString, Length, Matches, MaxLength } from 'class-validator';
import {
  ACCOUNT_MESSAGE, ACCOUNT_PATTERN, PASSWORD_MAX_LENGTH, PASSWORD_MESSAGE,
  PASSWORD_MIN_LENGTH,
} from '../../common/contracts';

/** AdministratorSigninDto —— POST /api/administrator/signin 请求体：登录 */
export class AdministratorSigninDto {
  @Matches(ACCOUNT_PATTERN, { message: ACCOUNT_MESSAGE })
  account!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  password!: string;
}

/** ChangeAdministratorPasswordDto —— PUT /api/administrator/password 请求体 */
export class ChangeAdministratorPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  oldPassword!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}

/** CreateAdministratorDto —— POST /api/administrator/accounts 请求体 */
export class CreateAdministratorDto {
  @Matches(ACCOUNT_PATTERN, { message: ACCOUNT_MESSAGE })
  account!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  password!: string;
}

/** ResetUserPasswordDto —— POST /api/administrator/reset-user-password 请求体 */
export class ResetUserPasswordDto {
  @Matches(ACCOUNT_PATTERN, { message: ACCOUNT_MESSAGE })
  account!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}
