import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '../entities/enums';
import { verifyJwt } from './auth.crypto';

export type AuthenticatedUser = {
  id: string;
  email: string;
  role: UserRole;
};

export type AuthenticatedRequest = Request & {
  user: AuthenticatedUser;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Token autentikasi tidak ditemukan.');
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyJwt(token);
    if (!payload) {
      throw new UnauthorizedException('Token tidak valid atau sudah kedaluwarsa.');
    }

    request.user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
    };
    return true;
  }
}

export type OptionalAuthenticatedRequest = Request & {
  user?: AuthenticatedUser;
};

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<OptionalAuthenticatedRequest>();
    const authHeader = request.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const payload = verifyJwt(authHeader.slice(7).trim());
      if (payload) {
        request.user = {
          id: payload.sub,
          email: payload.email,
          role: payload.role,
        };
      }
    }
    return true;
  }
}
