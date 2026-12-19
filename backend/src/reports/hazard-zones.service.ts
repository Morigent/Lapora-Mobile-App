import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EmergencyDocument, GeofenceAlert, HazardZone } from '../entities';
import { CreateGeofenceAlertDto } from './dto/create-geofence-alert.dto';

@Injectable()
export class HazardZonesService {
  constructor(
    @Optional() @Inject(DataSource) private readonly dataSource?: DataSource,
  ) {}

  private requireDataSource(): DataSource {
    if (!this.dataSource?.isInitialized) {
      throw new ServiceUnavailableException(
        'Database belum dikonfigurasi. Isi DATABASE_URL di backend/.env.',
      );
    }
    return this.dataSource;
  }

  async findActiveZones(lat?: number, lng?: number, radiusMeters?: number) {
    const ds = this.requireDataSource();
    const qb = ds
      .getRepository(HazardZone)
      .createQueryBuilder('zone')
      .where('zone.is_active = true')
      .andWhere('(zone.expires_at IS NULL OR zone.expires_at > NOW())');

    if (lat != null && lng != null) {
      const radius = radiusMeters ?? 10_000;
      qb.andWhere(
        'ST_DWithin(zone.center_point, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :radius)',
        {
          lng: Number(lng),
          lat: Number(lat),
          radius: Number(radius),
        },
      );
    }

    qb.orderBy('zone.created_at', 'DESC');
    return qb.getMany();
  }

  async recordGeofenceAlert(userId: string, dto: CreateGeofenceAlertDto) {
    const ds = this.requireDataSource();
    const zoneRepo = ds.getRepository(HazardZone);
    const alertRepo = ds.getRepository(GeofenceAlert);

    const zone = await zoneRepo.findOne({ where: { id: dto.hazard_zone_id } });
    if (!zone) {
      throw new NotFoundException('Zona bahaya tidak ditemukan.');
    }

    const saved = await alertRepo.save(
      alertRepo.create({
        hazard_zone_id: dto.hazard_zone_id,
        user_id: userId,
        event_type: dto.event_type,
        detected_lat: Number(dto.detected_lat),
        detected_lng: Number(dto.detected_lng),
        distance_to_center_meters: Number(dto.distance_to_center_meters),
      }),
    );

    return saved;
  }

  async findEmergencyDocuments() {
    const ds = this.requireDataSource();
    return ds
      .getRepository(EmergencyDocument)
      .find({ order: { updated_at: 'DESC' } });
  }
}
