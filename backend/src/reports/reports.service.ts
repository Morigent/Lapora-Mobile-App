import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Express } from 'express';
import { DataSource } from 'typeorm';
import {
  Report,
  ReportStatus,
  ReportStatusLog,
  ReportUpvote,
  UserRole,
} from '../entities';
import { CreateReportDto } from './dto/create-report.dto';
import { FilterReportsDto } from './dto/filter-reports.dto';
import { UpdateReportStatusDto } from './dto/update-report-status.dto';
import { ReportsEventsService } from './reports-events.service';

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

@Injectable()
export class ReportsService {
  constructor(
    @Optional() @Inject(DataSource) private readonly dataSource?: DataSource,
    @Optional() private readonly events?: ReportsEventsService,
  ) {}

  private requireDataSource(): DataSource {
    if (!this.dataSource?.isInitialized) {
      throw new ServiceUnavailableException(
        'Database belum dikonfigurasi. Isi DATABASE_URL di backend/.env.',
      );
    }
    return this.dataSource;
  }

  private async saveEvidenceFile(
    file: Express.Multer.File | undefined,
    fileStem: string,
  ): Promise<{ url: string; sha256: string }> {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException(
        'Foto bukti (watermarked_image) wajib diunggah.',
      );
    }
    if (!file.mimetype?.startsWith('image/')) {
      throw new BadRequestException('Berkas bukti harus berupa gambar.');
    }
    if (file.size > MAX_PHOTO_BYTES) {
      throw new BadRequestException(
        'Ukuran foto maksimal 8 MB.',
      );
    }

    const rawExt = extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_EXTS.has(rawExt) ? rawExt : '.jpg';
    const filename = `${fileStem}${ext}`;
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');

    const rawSupabaseUrl = process.env.SUPABASE_URL?.trim();
    const supabaseUrl = rawSupabaseUrl ? new URL(rawSupabaseUrl).origin : '';
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'report-media';

    if (supabaseUrl && serviceKey) {
      const uploadUrl = `${supabaseUrl}/storage/v1/object/${bucket}/${filename}`;
      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': file.mimetype || 'image/jpeg',
          'x-upsert': 'true',
        },
        body: new Uint8Array(file.buffer),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => res.statusText);
        throw new BadGatewayException(
          `Gagal mengunggah foto ke Supabase Storage: ${detail}`,
        );
      }
      return {
        url: `${supabaseUrl}/storage/v1/object/public/${bucket}/${filename}`,
        sha256,
      };
    }

    const uploadsDir = join(process.cwd(), 'uploads');
    await mkdir(uploadsDir, { recursive: true });
    await writeFile(join(uploadsDir, filename), file.buffer);

    return { url: `/uploads/${filename}`, sha256 };
  }

  async createReport(
    reporterId: string,
    dto: CreateReportDto,
    file?: Express.Multer.File,
  ) {
    const ds = this.requireDataSource();
    const reportRepo = ds.getRepository(Report);
    const logRepo = ds.getRepository(ReportStatusLog);

    const existing = await reportRepo.findOne({
      where: { client_uuid: dto.client_uuid },
    });
    if (existing) {
      if (existing.reporter_id !== reporterId) {
        throw new ConflictException(
          'client_uuid sudah digunakan oleh laporan lain.',
        );
      }
      return {
        idempotency_status: 'DUPLICATE_RETURNED' as const,
        report: existing,
      };
    }

    const savedMedia = await this.saveEvidenceFile(
      file,
      `report-${dto.client_uuid}`,
    );

    const saved = await reportRepo.save(
      reportRepo.create({
        client_uuid: dto.client_uuid,
        reporter_id: reporterId,
        title: dto.title.trim(),
        description: dto.description.trim(),
        category: dto.category,
        severity: dto.severity,
        status: ReportStatus.SUBMITTED,
        location: {
          type: 'Point',
          coordinates: [Number(dto.longitude), Number(dto.latitude)],
        },
        latitude: Number(dto.latitude),
        longitude: Number(dto.longitude),
        gps_accuracy_meters: dto.gps_accuracy_meters ?? null,
        address_text: dto.address_text?.trim() || null,
        watermarked_image_url: savedMedia.url,
        image_hash_sha256: savedMedia.sha256,
        captured_at: new Date(dto.captured_at),
        synced_from_vault: Boolean(dto.synced_from_vault),
        is_public: dto.is_public ?? true,
        notify_on_status: dto.notify_on_status ?? true,
      }),
    );

    await logRepo.save(
      logRepo.create({
        report_id: saved.id,
        changed_by_id: reporterId,
        previous_status: ReportStatus.DRAFT,
        new_status: ReportStatus.SUBMITTED,
        notes: 'Laporan diterima oleh server.',
      }),
    );

    this.events?.emitCreated(saved);

    return {
      idempotency_status: 'CREATED_NEW' as const,
      report: saved,
    };
  }

  async findReports(
    filterDto: FilterReportsDto,
    viewerId?: string,
    viewerRole?: UserRole,
  ) {
    const ds = this.requireDataSource();
    const qb = ds.getRepository(Report).createQueryBuilder('report');
    const isPrivileged =
      viewerRole === UserRole.ADMIN || viewerRole === UserRole.OFFICER;

    if (isPrivileged) {
      qb.where('1 = 1');
    } else if (viewerId) {
      qb.where(
        '(report.is_public = true OR report.reporter_id = :viewerId)',
        { viewerId },
      );
    } else {
      qb.where('report.is_public = true');
    }

    if (filterDto.statuses?.length) {
      qb.andWhere('report.status IN (:...statuses)', {
        statuses: filterDto.statuses,
      });
    } else if (filterDto.status) {
      qb.andWhere('report.status = :status', { status: filterDto.status });
    } else {
      qb.andWhere('report.status != :draft', { draft: ReportStatus.DRAFT });
    }

    if (filterDto.categories?.length) {
      qb.andWhere('report.category IN (:...categories)', {
        categories: filterDto.categories,
      });
    } else if (filterDto.category) {
      qb.andWhere('report.category = :category', {
        category: filterDto.category,
      });
    }

    if (filterDto.severity) {
      qb.andWhere('report.severity = :severity', {
        severity: filterDto.severity,
      });
    }

    if (filterDto.search?.trim()) {
      const q = `%${filterDto.search.trim()}%`;
      qb.andWhere(
        '(report.title ILIKE :q OR report.description ILIKE :q OR COALESCE(report.address_text, \'\') ILIKE :q)',
        { q },
      );
    }

    if (filterDto.windowDays && filterDto.windowDays > 0) {
      const since = new Date(
        Date.now() - filterDto.windowDays * 24 * 60 * 60 * 1000,
      );
      qb.andWhere('report.captured_at >= :since', { since });
    }

    if (filterDto.lat != null && filterDto.lng != null) {
      const radius = filterDto.radius_meters ?? 5000;
      qb.andWhere(
        'ST_DWithin(report.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :radius)',
        {
          lng: Number(filterDto.lng),
          lat: Number(filterDto.lat),
          radius: Number(radius),
        },
      );
    }

    qb.orderBy('report.created_at', 'DESC');
    const reports = await qb.getMany();
    return reports;
  }

  async findReportById(
    id: string,
    viewerId?: string,
    viewerRole?: UserRole,
  ): Promise<Report> {
    const ds = this.requireDataSource();
    const report = await ds.getRepository(Report).findOne({
      where: { id },
      relations: { status_logs: true },
      order: { status_logs: { created_at: 'ASC' } },
    });

    const isPrivileged =
      viewerRole === UserRole.OFFICER || viewerRole === UserRole.ADMIN;
    if (
      !report ||
      (!report.is_public && report.reporter_id !== viewerId && !isPrivileged)
    ) {
      throw new NotFoundException('Laporan tidak ditemukan.');
    }

    return report;
  }

  async updateReportStatus(
    id: string,
    actorId: string,
    actorRole: UserRole,
    dto: UpdateReportStatusDto,
    file?: Express.Multer.File,
  ) {
    const officerAllowed = new Set<ReportStatus>([
      ReportStatus.IN_PROGRESS,
      ReportStatus.PENDING_CONFIRMATION,
      ReportStatus.PENDING_REJECTION,
    ]);
    if (actorRole === UserRole.OFFICER && !officerAllowed.has(dto.status)) {
      throw new ForbiddenException(
        'Teknisi hanya dapat mengubah status ke Ditangani, Ajukan Selesai, atau Ajukan Tidak Valid. Keputusan akhir ada di Admin.',
      );
    }

    const needsNotes =
      dto.status === ReportStatus.PENDING_CONFIRMATION ||
      dto.status === ReportStatus.PENDING_REJECTION;
    if (needsNotes && (!dto.notes || dto.notes.trim().length < 5)) {
      throw new BadRequestException(
        'Catatan laporan lapangan minimal 5 karakter wajib diisi untuk konfirmasi Admin.',
      );
    }

    const ds = this.requireDataSource();
    const reportRepo = ds.getRepository(Report);
    const logRepo = ds.getRepository(ReportStatusLog);

    const report = await reportRepo.findOne({ where: { id } });
    if (!report) {
      throw new NotFoundException('Laporan tidak ditemukan.');
    }

    let resolutionImageUrl = dto.resolution_image_url?.trim() || null;
    if (file?.buffer?.length) {
      const uploaded = await this.saveEvidenceFile(
        file,
        `resolution-${report.id}-${Date.now()}`,
      );
      resolutionImageUrl = uploaded.url;
    }

    const previousStatus = report.status;
    report.status = dto.status;
    const updated = await reportRepo.save(report);

    const log = await logRepo.save(
      logRepo.create({
        report_id: report.id,
        changed_by_id: actorId,
        previous_status: previousStatus,
        new_status: dto.status,
        notes: dto.notes?.trim() || null,
        resolution_image_url: resolutionImageUrl,
      }),
    );

    this.events?.emitStatusUpdated(updated, log);

    return { report: updated, status_log: log };
  }

  async upvoteReport(reportId: string, userId: string) {
    const ds = this.requireDataSource();
    const reportRepo = ds.getRepository(Report);
    const upvoteRepo = ds.getRepository(ReportUpvote);

    const report = await reportRepo.findOne({ where: { id: reportId } });
    if (!report || (!report.is_public && report.reporter_id !== userId)) {
      throw new NotFoundException('Laporan tidak ditemukan.');
    }

    const existing = await upvoteRepo.findOne({
      where: { report_id: reportId, user_id: userId },
    });
    if (existing) {
      throw new ConflictException(
        'Anda sudah memberikan dukungan untuk laporan ini.',
      );
    }

    const upvote = await upvoteRepo.save(
      upvoteRepo.create({
        report_id: reportId,
        user_id: userId,
        user_distance_meters: null,
      }),
    );

    const newTotal = report.upvote_count + 1;
    await reportRepo.increment({ id: reportId }, 'upvote_count', 1);

    return {
      report_id: reportId,
      user_id: userId,
      upvoted_at: upvote.created_at,
      new_total_upvotes: newTotal,
    };
  }
}
