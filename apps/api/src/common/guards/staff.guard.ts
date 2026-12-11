import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { AuthUser } from '../../modules/auth/strategies/jwt.strategy';
import { can, type StaffCapability } from '../utils/permissions';

export const REQUIRED_CAPABILITY = 'requiredCapability';
/** 이 일을 할 수 있는 등급(관리자, 또는 권한표에 있으면 임원)만 통과시킨다. */
export const RequireCapability = (capability: StaffCapability) =>
  SetMetadata(REQUIRED_CAPABILITY, capability);

// 관리자·임원용 엔드포인트 가드 (SCRUM-342) — JwtAuthGuard 뒤에 나란히 건다:
// @UseGuards(JwtAuthGuard, StaffGuard) + @RequireCapability('manageNotices').
// 등급은 JwtStrategy가 요청마다 DB에서 읽어 둔 값을 쓴다 (AdminGuard와 같은 방식).
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const capability = this.reflector.get<StaffCapability | undefined>(
      REQUIRED_CAPABILITY,
      context.getHandler(),
    );
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!capability || !can(request.user, capability)) {
      throw new ForbiddenException('권한이 없습니다.');
    }
    return true;
  }
}
