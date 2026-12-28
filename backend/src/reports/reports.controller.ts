import 'multer';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MessageEvent,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Sse,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Express } from 'express';
import { Observable } from 'rxjs';
import {
  type AuthenticatedRequest,
  JwtAuthGuard,
  type OptionalAuthenticatedRequest,
  OptionalJwtAuthGuard,
} from '../auth/jwt.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../entities/enums';
import { CreateReportDto } from './dto/create-report.dto';
import { FilterReportsDto } from './dto/filter-reports.dto';
import { UpdateReportStatusDto } from './dto/update-report-status.dto';
import { ReportsEventsService } from './reports-events.service';
import { ReportsService } from './reports.service';

@ApiTags('1. Reports, Interactive Map & RxJS Filter')
@Controller('api/reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly reportsEvents: ReportsEventsService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('watermarked_image', {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Kirim laporan baru dengan foto bukti (Idempotent via client_uuid)',
    description:
      'Menerima payload multipart/form-data dari aplikasi mobile. Menggunakan client_uuid sebagai Idempotency Key agar laporan dari antrean offline tidak terduplikasi saat sinkronisasi ulang.',
  })
  @ApiBody({ type: CreateReportDto })
  @ApiResponse({
    status: 201,
    description: 'Laporan berhasil disimpan ke PostgreSQL/PostGIS.',
  })
  async createReport(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateReportDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const result = await this.reportsService.createReport(
      req.user.id,
      dto,
      file,
    );
    return {
      statusCode: 201,
      message:
        result.idempotency_status === 'DUPLICATE_RETURNED'
          ? 'Laporan dengan client_uuid ini sudah tersimpan sebelumnya.'
          : 'Laporan berhasil disimpan dan masuk ke antrean verifikasi.',
      idempotency_status: result.idempotency_status,
      data: result.report,
    };
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Daftar laporan untuk Peta Interaktif & Pencarian Real-Time (RxJS Debounce)',
    description:
      'Mengembalikan laporan publik (dan laporan privat milik akun yang sedang login) dengan filter keyword, kategori, status, rentang hari, dan radius PostGIS ST_DWithin.',
  })
  @ApiResponse({
    status: 200,
    description: 'Daftar laporan berdasarkan filter yang diterapkan.',
  })
  async getReports(
    @Req() req: OptionalAuthenticatedRequest,
    @Query() filterDto: FilterReportsDto,
  ) {
    const reports = await this.reportsService.findReports(
      filterDto,
      req.user?.id,
      req.user?.role,
    );
    return {
      statusCode: 200,
      applied_filters: {
        search: filterDto.search ?? null,
        category: filterDto.category ?? null,
        severity: filterDto.severity ?? null,
        status: filterDto.status ?? null,
        windowDays: filterDto.windowDays ?? null,
        center:
          filterDto.lat != null && filterDto.lng != null
            ? { lat: Number(filterDto.lat), lng: Number(filterDto.lng) }
            : null,
        radius_meters:
          filterDto.lat != null && filterDto.lng != null
            ? Number(filterDto.radius_meters ?? 5000)
            : null,
      },
      total: reports.length,
      data: reports,
    };
  }

  @Sse('stream')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Stream real-time Server-Sent Events (report.created & report.status_updated)',
    description:
      'Memancarkan pembaruan laporan baru dan perubahan status secara real-time. Laporan privat hanya dikirim ke pemiliknya.',
  })
  streamReports(
    @Req() req: OptionalAuthenticatedRequest,
  ): Observable<MessageEvent> {
    return this.reportsEvents.streamFor(req.user?.id, req.user?.role);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Detail laporan beserta riwayat perubahan status (status_logs)',
  })
  @ApiParam({ name: 'id', description: 'UUID laporan' })
  @ApiResponse({ status: 200, description: 'Detail laporan ditemukan.' })
  @ApiResponse({
    status: 404,
    description: 'Laporan tidak ditemukan atau bersifat privat.',
  })
  async getReportById(
    @Req() req: OptionalAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const report = await this.reportsService.findReportById(
      id,
      req.user?.id,
      req.user?.role,
    );
    return {
      statusCode: 200,
      data: report,
    };
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OFFICER, UserRole.ADMIN)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('resolution_image', {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary:
      'Perbarui status penanganan laporan + opsional foto bukti lapangan (OFFICER/ADMIN)',
  })
  @ApiParam({ name: 'id', description: 'UUID laporan' })
  @ApiBody({ type: UpdateReportStatusDto })
  @ApiResponse({ status: 200, description: 'Status laporan diperbarui.' })
  @ApiResponse({
    status: 403,
    description: 'Akses ditolak berdasarkan role (OFFICER tidak dapat finalisasi resolved/rejected).',
  })
  async updateReportStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReportStatusDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const result = await this.reportsService.updateReportStatus(
      id,
      req.user.id,
      req.user.role,
      dto,
      file,
    );
    return {
      statusCode: 200,
      message: 'Status laporan berhasil diperbarui.',
      data: result.report,
      status_log: result.status_log,
    };
  }

  @Post(':id/upvote')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Crowdsourcing upvote untuk memvalidasi urgensi laporan oleh warga',
  })
  @ApiParam({ name: 'id', description: 'UUID laporan yang di-upvote' })
  @ApiResponse({
    status: 200,
    description: 'Upvote berhasil dicatat dan counter bertambah.',
  })
  @ApiResponse({
    status: 409,
    description: 'Akun ini sudah pernah memberikan upvote pada laporan ini.',
  })
  async upvoteReport(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.reportsService.upvoteReport(id, req.user.id);
    return {
      statusCode: 200,
      message: 'Validasi laporan berhasil ditambahkan.',
      data,
    };
  }
}
