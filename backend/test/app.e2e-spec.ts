import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Global, INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { signJwt } from '../src/auth/auth.crypto';
import { AuthModule } from '../src/auth/auth.module';
import {
  Report,
  ReportCategory,
  ReportStatus,
  ReportStatusLog,
  ReportUpvote,
  SeverityLevel,
  User,
  UserRole,
} from '../src/entities';
import { ReportsModule } from '../src/reports/reports.module';

function createInMemoryDataSource() {
  const users: User[] = [];
  const reports: Report[] = [];
  const logs: ReportStatusLog[] = [];
  const upvotes: ReportUpvote[] = [];
  let seq = 1;
  const nextUuid = () =>
    `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const userRepo = {
    findOne: async ({ where }: { where: Partial<User> }) =>
      users.find((u) => {
        if (where.email !== undefined) return u.email === where.email;
        if (where.phone !== undefined) return u.phone === where.phone;
        if (where.id !== undefined) return u.id === where.id;
        return false;
      }) ?? null,
    create: (input: Partial<User>) =>
      ({
        id: nextUuid(),
        role: UserRole.CITIZEN,
        is_public: true,
        notify_on_status: true,
        phone: null,
        ...input,
      }) as User,
    save: async (user: User) => {
      const idx = users.findIndex((u) => u.id === user.id);
      if (idx >= 0) users[idx] = user;
      else users.push(user);
      return user;
    },
  };

  const reportRepo = {
    findOne: async ({ where }: { where: Partial<Report> }) => {
      const found =
        reports.find((r) => {
          if (where.client_uuid !== undefined) return r.client_uuid === where.client_uuid;
          if (where.id !== undefined) return r.id === where.id;
          return false;
        }) ?? null;
      if (!found) return null;
      found.status_logs = logs.filter((l) => l.report_id === found.id);
      return found;
    },
    create: (input: Partial<Report>) =>
      ({
        id: nextUuid(),
        upvote_count: 0,
        created_at: new Date(),
        updated_at: new Date(),
        ...input,
      }) as Report,
    save: async (row: Report) => {
      const idx = reports.findIndex((r) => r.id === row.id);
      if (idx >= 0) reports[idx] = row;
      else reports.push(row);
      return row;
    },
    increment: async ({ id }: { id: string }, field: string, amount: number) => {
      const found = reports.find((r) => r.id === id);
      if (found && field === 'upvote_count') found.upvote_count += amount;
    },
  };

  const logRepo = {
    create: (input: Partial<ReportStatusLog>) =>
      ({ id: nextUuid(), created_at: new Date(), ...input }) as ReportStatusLog,
    save: async (row: ReportStatusLog) => {
      logs.push(row);
      return row;
    },
  };

  const upvoteRepo = {
    findOne: async ({ where }: { where: Partial<ReportUpvote> }) =>
      upvotes.find(
        (u) => u.report_id === where.report_id && u.user_id === where.user_id,
      ) ?? null,
    create: (input: Partial<ReportUpvote>) =>
      ({ id: nextUuid(), created_at: new Date(), ...input }) as ReportUpvote,
    save: async (row: ReportUpvote) => {
      upvotes.push(row);
      return row;
    },
  };

  return {
    isInitialized: true,
    getRepository(entity: unknown) {
      if (entity === User) return userRepo;
      if (entity === Report) return reportRepo;
      if (entity === ReportStatusLog) return logRepo;
      if (entity === ReportUpvote) return upvoteRepo;
      throw new Error('Unexpected entity');
    },
  } as unknown as DataSource;
}

describe('Civic Pulse API (e2e)', () => {
  let app: INestApplication<App>;
  const e2eClientUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const uploadedFile = join(process.cwd(), 'uploads', `report-${e2eClientUuid}.jpg`);

  beforeAll(async () => {
    // Force local fallback in e2e so no real cloud storage is touched
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const mockDs = createInMemoryDataSource();

    @Global()
    @Module({
      providers: [{ provide: DataSource, useValue: mockDs }],
      exports: [DataSource],
    })
    class MockDbModule {}

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [MockDbModule, AuthModule, ReportsModule],
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadedFile, { force: true });
  });

  it('GET / returns Hello World!', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('runs full auth -> create private report -> validation -> privacy -> status update flow', async () => {
    const server = app.getHttpServer();

    // 1. Register
    const reg = await request(server)
      .post('/api/auth/register')
      .send({
        name: 'Warga E2E',
        email: 'warga.e2e@lapora.id',
        phone: '081233334444',
        password: 'password123',
      })
      .expect(201);

    const token = (reg.body as { token: string }).token;
    expect(token).toBeTruthy();

    // 2. Login + reject wrong password
    await request(server)
      .post('/api/auth/login')
      .send({ email: 'warga.e2e@lapora.id', password: 'wrongpassword' })
      .expect(401);

    await request(server)
      .post('/api/auth/login')
      .send({ email: 'warga.e2e@lapora.id', password: 'password123' })
      .expect(200);

    // 3. Protected /api/auth/me
    await request(server).get('/api/auth/me').expect(401);
    const me = await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((me.body as { email: string }).email).toBe('warga.e2e@lapora.id');

    // 4. Reject invalid coordinates (> 90)
    await request(server)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('client_uuid', e2eClientUuid)
      .field('title', 'Koordinat salah')
      .field('description', 'Deskripsi cukup panjang untuk melewati batas minimal.')
      .field('category', ReportCategory.POTHOLE)
      .field('severity', SeverityLevel.HIGH)
      .field('latitude', '123.45')
      .field('longitude', '110.37')
      .field('captured_at', '2026-12-19T10:00:00.000Z')
      .attach('watermarked_image', Buffer.from('img-bytes'), {
        filename: 'test.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);

    // 5. Create private report + idempotent retry
    const created = await request(server)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('client_uuid', e2eClientUuid)
      .field('title', 'Jalan berlubang E2E')
      .field('description', 'Lubang cukup lebar di persimpangan utama, bahaya malam hari.')
      .field('category', ReportCategory.POTHOLE)
      .field('severity', SeverityLevel.HIGH)
      .field('latitude', '-7.7938')
      .field('longitude', '110.3701')
      .field('captured_at', '2026-12-19T10:00:00.000Z')
      .field('is_public', 'false')
      .attach('watermarked_image', Buffer.from('img-bytes'), {
        filename: 'test.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);

    const createdBody = created.body as {
      idempotency_status: string;
      data: { id: string };
    };
    expect(createdBody.idempotency_status).toBe('CREATED_NEW');
    const reportId = createdBody.data.id;

    // 6. Privacy isolation: anonymous gets 404, owner gets 200
    await request(server).get(`/api/reports/${reportId}`).expect(404);
    await request(server)
      .get(`/api/reports/${reportId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // 7. RBAC: CITIZEN gets 403, OFFICER cannot resolve directly (403) but can submit pending_confirmation (200), ADMIN finalizes resolved (200)
    await request(server)
      .patch(`/api/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: ReportStatus.UNDER_REVIEW, notes: 'Warga coba ubah' })
      .expect(403);

    const officerToken = signJwt({
      sub: '00000000-0000-4000-8000-888888888888',
      email: 'teknisi@lapora.id',
      role: UserRole.OFFICER,
    });

    await request(server)
      .patch(`/api/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ status: ReportStatus.RESOLVED, notes: 'Teknisi coba langsung selesai' })
      .expect(403);

    await request(server)
      .patch(`/api/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        status: ReportStatus.PENDING_CONFIRMATION,
        notes: 'Sudah ditambal rapi, mohon konfirmasi admin.',
      })
      .expect(200);

    const adminToken = signJwt({
      sub: '00000000-0000-4000-8000-999999999999',
      email: 'admin@lapora.id',
      role: UserRole.ADMIN,
    });

    const patched = await request(server)
      .patch(`/api/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: ReportStatus.RESOLVED, notes: 'Dikonfirmasi selesai oleh admin.' })
      .expect(200);

    expect((patched.body as { data: { status: string } }).data.status).toBe(
      ReportStatus.RESOLVED,
    );
  });
});
