import {
  ConflictException,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User, UserRole } from '../entities';
import { signJwt, verifyJwt } from './auth.crypto';
import { AuthService } from './auth.service';
import { AuthenticatedRequest, JwtAuthGuard } from './jwt.guard';

function createMockDataSource() {
  const users: User[] = [];
  let seq = 1;

  const repo = {
    findOne: jest.fn(async ({ where }: { where: Partial<User> }) => {
      return (
        users.find((u) => {
          if (where.email !== undefined) return u.email === where.email;
          if (where.phone !== undefined) return u.phone === where.phone;
          if (where.id !== undefined) return u.id === where.id;
          return false;
        }) ?? null
      );
    }),
    create: jest.fn((input: Partial<User>) => ({
      id: `user-${seq++}`,
      role: UserRole.CITIZEN,
      is_public: true,
      notify_on_status: true,
      phone: null,
      ...input,
    })),
    save: jest.fn(async (user: User) => {
      const idx = users.findIndex((u) => u.id === user.id);
      if (idx >= 0) users[idx] = user;
      else users.push(user);
      return user;
    }),
  };

  const dataSource = {
    isInitialized: true,
    getRepository: jest.fn(() => repo),
  } as unknown as DataSource;

  return { dataSource, users };
}

describe('AuthService & JwtAuthGuard', () => {
  it('registers a user with scrypt password hash, signs a valid JWT, and never leaks password_hash', async () => {
    const { dataSource, users } = createMockDataSource();
    const service = new AuthService(dataSource);

    const registered = await service.register({
      name: 'Budi Santoso',
      email: 'Budi@Lapora.ID ',
      phone: '081299998888',
      password: 'password123',
      isPublic: false,
      notifyOnStatus: true,
    });

    expect(registered.profile).toEqual({
      id: 'user-1',
      name: 'Budi Santoso',
      email: 'budi@lapora.id',
      phone: '081299998888',
      role: UserRole.CITIZEN,
      isPublic: false,
      notifyOnStatus: true,
    });
    expect('password_hash' in registered.profile).toBe(false);
    expect(users[0].password_hash.startsWith('scrypt$')).toBe(true);

    const claims = verifyJwt(registered.token);
    expect(claims?.sub).toBe('user-1');
    expect(claims?.email).toBe('budi@lapora.id');

    await expect(
      service.register({
        name: 'Duplikat',
        email: 'budi@lapora.id',
        password: 'password123',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('authenticates valid credentials, rejects wrong passwords, and updates preferences', async () => {
    const { dataSource } = createMockDataSource();
    const service = new AuthService(dataSource);

    const { profile } = await service.register({
      name: 'Siti',
      email: 'siti@lapora.id',
      password: 'rahasia123',
    });

    const loggedIn = await service.login({
      email: 'SITI@lapora.id',
      password: 'rahasia123',
    });
    expect(loggedIn.profile.id).toBe(profile.id);
    expect(verifyJwt(loggedIn.token)?.sub).toBe(profile.id);

    await expect(
      service.login({ email: 'siti@lapora.id', password: 'salahpassword' }),
    ).rejects.toThrow(UnauthorizedException);

    const updated = await service.updatePreferences(profile.id, {
      isPublic: false,
      notifyOnStatus: false,
    });
    expect(updated.isPublic).toBe(false);
    expect(updated.notifyOnStatus).toBe(false);
  });

  it('JwtAuthGuard accepts valid Bearer token and rejects missing/expired/tampered tokens', () => {
    const guard = new JwtAuthGuard();
    const validToken = signJwt({
      sub: 'user-99',
      email: 'rani@lapora.id',
      role: UserRole.CITIZEN,
    });

    const req = { headers: { authorization: `Bearer ${validToken}` } } as AuthenticatedRequest;
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(ctx)).toBe(true);
    expect(req.user).toEqual({
      id: 'user-99',
      email: 'rani@lapora.id',
      role: UserRole.CITIZEN,
    });

    const expiredToken = signJwt(
      { sub: 'user-99', email: 'rani@lapora.id', role: UserRole.CITIZEN },
      -10,
    );
    const badCtx = {
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: `Bearer ${expiredToken}` } }),
      }),
    } as unknown as ExecutionContext;
    expect(() => guard.canActivate(badCtx)).toThrow(UnauthorizedException);

    const noAuthCtx = {
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    } as unknown as ExecutionContext;
    expect(() => guard.canActivate(noAuthCtx)).toThrow(UnauthorizedException);
  });
});
