import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../entities/enums';
import type { AuthenticatedRequest } from './jwt.guard';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles?.length) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.user || !requiredRoles.includes(req.user.role)) {
      throw new ForbiddenException(
        'Akses ditolak: hanya petugas atau admin yang dapat melakukan aksi ini.',
      );
    }
    return true;
  }
}
