/**
 * ============================================================================
 * 模块：API 板块 / 用户 DTO（server/src/api/user/user.dto.ts）
 * 职责：定义 /api/user 各接口的入参契约（class-validator 强类型校验）。
 *       令牌统一走 Authorization: Bearer 头，不再出现在请求体中；
 *       账号/口令/资料长度常量引用 common/contracts，避免规则漂移。
 * 依赖：class-validator；common/contracts。
 * ============================================================================
 */
import { IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import {
  ACCOUNT_MESSAGE, ACCOUNT_PATTERN, PASSWORD_MAX_LENGTH, PASSWORD_MESSAGE,
  PASSWORD_MIN_LENGTH, PROFILE_LIMITS,
} from '../../common/contracts';

/** SignupDto —— POST /api/user/signup 请求体：注册（成功即自动登录） */
export class SignupDto {
  @Matches(ACCOUNT_PATTERN, { message: ACCOUNT_MESSAGE })
  account!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  password!: string;
}

/** SigninDto —— POST /api/user/signin 请求体：登录 */
export class SigninDto {
  @Matches(ACCOUNT_PATTERN, { message: '账号格式不正确' })
  account!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  password!: string;
}

/** UpdateAvatarDto —— PUT /api/user/avatar 请求体：更新头像
 * image 为 base64（无 data: 前缀）；解码后大小与图片格式由 service 再校验 */
export class UpdateAvatarDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1400000)
  image!: string;
}

/** UpdateProfileDto —— PUT /api/user/profile 请求体：更新资料
 * 字段全部可选（空串=清空该项）；长度在此约束，邮箱格式由 service 再校验 */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(PROFILE_LIMITS.name, { message: `姓名长度须不超过 ${PROFILE_LIMITS.name} 字` })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PROFILE_LIMITS.email, { message: `邮箱长度须不超过 ${PROFILE_LIMITS.email} 字符` })
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PROFILE_LIMITS.studentId, { message: `学号长度须不超过 ${PROFILE_LIMITS.studentId} 字符` })
  studentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PROFILE_LIMITS.bio, { message: `个人简介长度须不超过 ${PROFILE_LIMITS.bio} 字` })
  bio?: string;
}

/** ChangePasswordDto —— PUT /api/user/password 请求体：修改口令 */
export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  oldPassword!: string;

  @IsString()
  @IsNotEmpty()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}

/** DeleteAccountDto —— DELETE /api/user/account 请求体：注销前口令复核 */
export class DeleteAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;
}
