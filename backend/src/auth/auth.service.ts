import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { User, UserRole } from '../entities';
import { hashPassword, signJwt, verifyPassword } from './auth.crypto';
import { LoginDto, RegisterDto, UpdatePreferencesDto } from './auth.dto';

export type AuthUserProfile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isPublic: boolean;
  notifyOnStatus: boolean;
};

export type AuthTokenResponse = {
  token: string;
  profile: AuthUserProfile;
};

function toProfile(user: User): AuthUserProfile {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? '',
    role: user.role,
    isPublic: user.is_public,
    notifyOnStatus: user.notify_on_status,
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Optional() @Inject(DataSource) private readonly dataSource?: DataSource,
  ) {}

  private getUserRepo(): Repository<User> {
    if (!this.dataSource?.isInitialized) {
      throw new ServiceUnavailableException(
        'Database belum dikonfigurasi. Isi DATABASE_URL di backend/.env.',
      );
    }
    return this.dataSource.getRepository(User);
  }

  async register(dto: RegisterDto): Promise<AuthTokenResponse> {
    const repo = this.getUserRepo();
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone?.trim() || null;

    const existingEmail = await repo.findOne({ where: { email } });
    if (existingEmail) {
      throw new ConflictException(
        'Email ini sudah terdaftar. Masuk dengan akun tersebut.',
      );
    }
    if (phone) {
      const existingPhone = await repo.findOne({ where: { phone } });
      if (existingPhone) {
        throw new ConflictException('Nomor telepon ini sudah terdaftar.');
      }
    }

    const passwordHash = await hashPassword(dto.password);
    const saved = await repo.save(
      repo.create({
        name: dto.name.trim(),
        email,
        phone,
        password_hash: passwordHash,
        role: UserRole.CITIZEN,
        is_public: dto.isPublic ?? true,
        notify_on_status: dto.notifyOnStatus ?? true,
      }),
    );

    const token = signJwt({
      sub: saved.id,
      email: saved.email,
      role: saved.role,
    });
    return { token, profile: toProfile(saved) };
  }

  async login(dto: LoginDto): Promise<AuthTokenResponse> {
    const repo = this.getUserRepo();
    const email = dto.email.trim().toLowerCase();
    const user = await repo.findOne({ where: { email } });

    if (!user || !(await verifyPassword(dto.password, user.password_hash))) {
      throw new UnauthorizedException('Email atau kata sandi tidak cocok.');
    }

    const token = signJwt({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    return { token, profile: toProfile(user) };
  }

  async getProfile(userId: string): Promise<AuthUserProfile> {
    const repo = this.getUserRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Akun tidak ditemukan.');
    }
    return toProfile(user);
  }

  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<AuthUserProfile> {
    const repo = this.getUserRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Akun tidak ditemukan.');
    }

    if (dto.isPublic !== undefined) user.is_public = dto.isPublic;
    if (dto.notifyOnStatus !== undefined) {
      user.notify_on_status = dto.notifyOnStatus;
    }

    const updated = await repo.save(user);
    return toProfile(updated);
  }
}
