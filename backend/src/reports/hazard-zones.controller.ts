import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt.guard';
import { CreateGeofenceAlertDto } from './dto/create-geofence-alert.dto';
import { HazardZonesService } from './hazard-zones.service';

@ApiTags('2. Geofencing & Scoped Storage Vault')
@Controller('api')
export class HazardZonesController {
  constructor(private readonly hazardZonesService: HazardZonesService) {}

  @Get('hazard-zones')
  @ApiOperation({
    summary:
      'Daftar zona bahaya aktif untuk fitur Geofencing perangkat warga',
    description:
      'Mengembalikan daftar zona bahaya aktif dari PostgreSQL/PostGIS (opsional difilter dengan radius ST_DWithin bila lat & lng dikirim).',
  })
  @ApiQuery({ name: 'lat', required: false, type: Number })
  @ApiQuery({ name: 'lng', required: false, type: Number })
  @ApiQuery({ name: 'radius_meters', required: false, type: Number })
  @ApiResponse({
    status: 200,
    description: 'Daftar zona bahaya aktif.',
  })
  async getHazardZones(
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
    @Query('radius_meters') radiusMeters?: string,
  ) {
    const parsedLat = lat !== undefined ? Number(lat) : undefined;
    const parsedLng = lng !== undefined ? Number(lng) : undefined;
    const parsedRadius =
      radiusMeters !== undefined ? Number(radiusMeters) : undefined;

    const zones = await this.hazardZonesService.findActiveZones(
      Number.isFinite(parsedLat) ? parsedLat : undefined,
      Number.isFinite(parsedLng) ? parsedLng : undefined,
      Number.isFinite(parsedRadius) ? parsedRadius : undefined,
    );

    return {
      statusCode: 200,
      total_active_zones: zones.length,
      data: zones,
    };
  }

  @Post('geofence-alerts')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Catat alert ketika warga memasuki radius zona bahaya merah',
  })
  @ApiBody({ type: CreateGeofenceAlertDto })
  @ApiResponse({
    status: 201,
    description: 'Log event geofence berhasil disimpan.',
  })
  async recordGeofenceAlert(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateGeofenceAlertDto,
  ) {
    const saved = await this.hazardZonesService.recordGeofenceAlert(
      req.user.id,
      dto,
    );
    return {
      statusCode: 201,
      message: 'Geofence alert event berhasil disimpan ke telemetri sistem.',
      data: saved,
    };
  }

  @Get('vault/emergency-documents')
  @ApiOperation({
    summary:
      'Daftar dokumen SOP mitigasi darurat untuk diunduh ke Scoped Storage Vault',
  })
  @ApiResponse({
    status: 200,
    description: 'Daftar berkas SOP mitigasi darurat.',
  })
  async getEmergencyDocuments() {
    const docs = await this.hazardZonesService.findEmergencyDocuments();
    return {
      statusCode: 200,
      total: docs.length,
      data: docs,
    };
  }
}
