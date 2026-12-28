import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Express } from 'express';
import { DataSource } from 'typeorm';
import {
  Report,
  ReportCategory,
  ReportStatus,
  ReportStatusLog,
  ReportUpvote,
  SeverityLevel,
  UserRole,
} from '../entities';
import { ReportsService } from './reports.service';

function createMockReportsDataSource() {
  const reports: Report[] = [];
  const logs: ReportStatusLog[] = [];
  const upvotes: ReportUpvote[] = [];
  let seq = 1;

  const reportRepo = {
    findOne: jest.fn(async ({ where }: { where: Partial<Report> }) => {
      const found =
        reports.find((r) => {
          if (where.client_uuid !== undefined) return r.client_uuid === where.client_uuid;
          if (where.id !== undefined) return r.id === where.id;
          return false;
        }) ?? null;
      if (!found) return null;
      found.status_logs = logs.filter((l) => l.report_id === found.id);
      return found;
    }),
    create: jest.fn((input: Partial<Report>) => ({
      id: `rpt-${seq++}`,
      upvote_count: 0,
      created_at: new Date(),
      updated_at: new Date(),
      ...input,
    })),
    save: jest.fn(async (row: Report) => {
      const idx = reports.findIndex((r) => r.id === row.id);
      if (idx >= 0) reports[idx] = row;
      else reports.push(row);
      return row;
    }),
    increment: jest.fn(async ({ id }: { id: string }, field: string, amount: number) => {
      const found = reports.find((r) => r.id === id);
      if (found && field === 'upvote_count') found.upvote_count += amount;
    }),
  };

  const logRepo = {
    create: jest.fn((input: Partial<ReportStatusLog>) => ({
      id: `log-${seq++}`,
      created_at: new Date(),
      ...input,
    })),
    save: jest.fn(async (row: ReportStatusLog) => {
      logs.push(row);
      return row;
    }),
  };

  const upvoteRepo = {
    findOne: jest.fn(async ({ where }: { where: Partial<ReportUpvote> }) => {
      return (
        upvotes.find(
          (u) => u.report_id === where.report_id && u.user_id === where.user_id,
        ) ?? null
      );
    }),
    create: jest.fn((input: Partial<ReportUpvote>) => ({
      id: `up-${seq++}`,
      created_at: new Date(),
      ...input,
    })),
    save: jest.fn(async (row: ReportUpvote) => {
      upvotes.push(row);
      return row;
    }),
  };

  const dataSource = {
    isInitialized: true,
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Report) return reportRepo;
      if (entity === ReportStatusLog) return logRepo;
      if (entity === ReportUpvote) return upvoteRepo;
      throw new Error('Unexpected entity');
    }),
  } as unknown as DataSource;

  return { dataSource, reports, logs, upvotes };
}

describe('ReportsService', () => {
  const testClientUuid = '99999999-9999-4999-8999-999999999999';
  const uploadedPath = join(process.cwd(), 'uploads', `report-${testClientUuid}.jpg`);

  afterAll(async () => {
    await rm(uploadedPath, { force: true });
  });

  it('creates a report with SHA-256 hash and returns DUPLICATE_RETURNED on idempotent retry', async () => {
    const { dataSource, reports, logs } = createMockReportsDataSource();
    const service = new ReportsService(dataSource);
    const fakeFile = {
      originalname: 'evidence.jpg',
      mimetype: 'image/jpeg',
      size: 12,
      buffer: Buffer.from('fake-jpg-bin'),
    } as Express.Multer.File;

    const dto = {
      client_uuid: testClientUuid,
      title: 'Jalan berlubang di Jl. Kaliurang',
      description: 'Lubang besar 40 cm sangat membahayakan pengendara.',
      category: ReportCategory.POTHOLE,
      severity: SeverityLevel.HIGH,
      latitude: -7.7938,
      longitude: 110.3701,
      captured_at: '2026-12-19T10:00:00.000Z',
      is_public: false,
      notify_on_status: true,
      watermarked_image: null,
    };

    const first = await service.createReport('user-1', dto, fakeFile);
    expect(first.idempotency_status).toBe('CREATED_NEW');
    expect(first.report.watermarked_image_url).toBe(`/uploads/report-${testClientUuid}.jpg`);
    expect(first.report.image_hash_sha256).toHaveLength(64);
    expect(first.report.is_public).toBe(false);
    expect(logs).toHaveLength(1);

    const retry = await service.createReport('user-1', dto, fakeFile);
    expect(retry.idempotency_status).toBe('DUPLICATE_RETURNED');
    expect(reports).toHaveLength(1);
    expect(logs).toHaveLength(1);

    await expect(service.createReport('user-2', dto, fakeFile)).rejects.toThrow(
      ConflictException,
    );
  });

  it('rejects missing or non-image uploads', async () => {
    const { dataSource } = createMockReportsDataSource();
    const service = new ReportsService(dataSource);
    const dto = {
      client_uuid: '88888888-8888-4888-8888-888888888888',
      title: 'Tes',
      description: 'Deskripsi laporan minimal dua puluh karakter.',
      category: ReportCategory.DRAINAGE,
      severity: SeverityLevel.LOW,
      latitude: -7.79,
      longitude: 110.37,
      captured_at: '2026-12-19T10:00:00.000Z',
      watermarked_image: null,
    };

    await expect(service.createReport('user-1', dto, undefined)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('uploads evidence to Supabase Storage when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set', async () => {
    const { dataSource } = createMockReportsDataSource();
    const service = new ReportsService(dataSource);
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevBucket = process.env.SUPABASE_STORAGE_BUCKET;
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"Key":"report-media/report-cloud.jpg"}',
    } as Response);

    try {
      process.env.SUPABASE_URL = 'https://example.supabase.co';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-secret';
      process.env.SUPABASE_STORAGE_BUCKET = 'report-media';

      const fakeFile = {
        originalname: 'evidence.jpg',
        mimetype: 'image/jpeg',
        size: 10,
        buffer: Buffer.from('cloud-foto'),
      } as Express.Multer.File;

      const cloudUuid = '66666666-6666-4666-8666-666666666666';
      const created = await service.createReport(
        'user-1',
        {
          client_uuid: cloudUuid,
          title: 'Lampu mati',
          description: 'Lampu jalan mati di persimpangan utama.',
          category: ReportCategory.STREETLIGHT,
          severity: SeverityLevel.MEDIUM,
          latitude: -7.78,
          longitude: 110.39,
          captured_at: '2026-12-19T10:00:00.000Z',
          watermarked_image: null,
        },
        fakeFile,
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        `https://example.supabase.co/storage/v1/object/report-media/report-${cloudUuid}.jpg`,
        expect.objectContaining({ method: 'POST' }),
      );
      expect(created.report.watermarked_image_url).toBe(
        `https://example.supabase.co/storage/v1/object/public/report-media/report-${cloudUuid}.jpg`,
      );
    } finally {
      fetchSpy.mockRestore();
      if (prevUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      if (prevBucket === undefined) delete process.env.SUPABASE_STORAGE_BUCKET;
      else process.env.SUPABASE_STORAGE_BUCKET = prevBucket;
    }
  });

  it('enforces private report isolation, logs status updates, and blocks duplicate upvotes', async () => {
    const { dataSource, reports, logs } = createMockReportsDataSource();
    const service = new ReportsService(dataSource);
    reports.push({
      id: 'rpt-priv',
      client_uuid: '77777777-7777-4777-8777-777777777777',
      reporter_id: 'owner-1',
      title: 'Laporan Privat',
      description: 'Detail privat',
      category: ReportCategory.STREETLIGHT,
      severity: SeverityLevel.MEDIUM,
      status: ReportStatus.SUBMITTED,
      location: { type: 'Point', coordinates: [110.37, -7.79] },
      latitude: -7.79,
      longitude: 110.37,
      gps_accuracy_meters: 5,
      address_text: null,
      watermarked_image_url: '/uploads/x.jpg',
      image_hash_sha256: null,
      captured_at: new Date(),
      synced_from_vault: false,
      is_public: false,
      notify_on_status: true,
      upvote_count: 0,
      created_at: new Date(),
      updated_at: new Date(),
    } as Report);

    await expect(
      service.findReportById('rpt-priv', 'other-citizen', UserRole.CITIZEN),
    ).rejects.toThrow(NotFoundException);

    const byOwner = await service.findReportById('rpt-priv', 'owner-1', UserRole.CITIZEN);
    expect(byOwner.id).toBe('rpt-priv');

    const byOfficer = await service.findReportById('rpt-priv', 'officer-1', UserRole.OFFICER);
    expect(byOfficer.id).toBe('rpt-priv');

    await expect(
      service.updateReportStatus('rpt-priv', 'officer-1', UserRole.OFFICER, {
        status: ReportStatus.RESOLVED,
        notes: 'Langsung selesai',
      }),
    ).rejects.toThrow(ForbiddenException);

    const statusResult = await service.updateReportStatus(
      'rpt-priv',
      'officer-1',
      UserRole.OFFICER,
      {
        status: ReportStatus.PENDING_CONFIRMATION,
        notes: 'Perbaikan selesai, mohon konfirmasi admin',
      },
    );
    expect(statusResult.report.status).toBe(ReportStatus.PENDING_CONFIRMATION);
    expect(logs).toHaveLength(1);
    expect(logs[0].previous_status).toBe(ReportStatus.SUBMITTED);
    expect(logs[0].new_status).toBe(ReportStatus.PENDING_CONFIRMATION);

    const up = await service.upvoteReport('rpt-priv', 'owner-1');
    expect(up.new_total_upvotes).toBe(1);
    await expect(service.upvoteReport('rpt-priv', 'owner-1')).rejects.toThrow(
      ConflictException,
    );
  });
});
