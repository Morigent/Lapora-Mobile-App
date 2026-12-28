import 'dotenv/config';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { hashPassword } from '../auth/auth.crypto';
import {
  EmergencyDocument,
  GeofenceAlert,
  HazardZone,
  Report,
  ReportCategory,
  ReportStatus,
  ReportStatusLog,
  ReportUpvote,
  SeverityLevel,
  User,
  UserRole,
} from '../entities';

export const DATABASE_ENTITIES = [
  User,
  Report,
  ReportUpvote,
  ReportStatusLog,
  HazardZone,
  GeofenceAlert,
  EmergencyDocument,
];

export function resolvePgSsl(
  databaseUrl: string,
  dbSslEnv = process.env.DB_SSL,
): boolean | { rejectUnauthorized: boolean } {
  if (dbSslEnv === 'false') return false;
  if (dbSslEnv === 'true') return { rejectUnauthorized: false };
  const isLocal = /@(localhost|127\.0\.0\.1)(:|\/)/i.test(databaseUrl);
  return isLocal ? false : { rejectUnauthorized: false };
}

export async function ensurePostgisExtension(databaseUrl: string): Promise<void> {
  const bootstrapSource = new DataSource({
    type: 'postgres',
    url: databaseUrl,
    ssl: resolvePgSsl(databaseUrl),
    synchronize: false,
  });
  await bootstrapSource.initialize();
  try {
    await bootstrapSource.query('CREATE EXTENSION IF NOT EXISTS postgis;');
    await bootstrapSource.query(`
      DO $$
      DECLARE
        enum_name text;
      BEGIN
        FOREACH enum_name IN ARRAY ARRAY[
          'reports_status_enum',
          'report_status_logs_previous_status_enum',
          'report_status_logs_new_status_enum'
        ] LOOP
          IF EXISTS (SELECT 1 FROM pg_type WHERE typname = enum_name) THEN
            EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', enum_name, 'pending_confirmation');
            EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', enum_name, 'pending_rejection');
          END IF;
        END LOOP;
      END $$;
    `);
  } finally {
    await bootstrapSource.destroy();
  }
}

export type SeedSummary = {
  userCreated: boolean;
  adminCreated: boolean;
  officerCreated: boolean;
  hazardZonesInserted: number;
  reportsInserted: number;
};

const SEED_USER_EMAIL = 'rani@lapora.id';
const SEED_ADMIN_EMAIL = 'admin@lapora.id';
const SEED_OFFICER_EMAIL = 'teknisi@lapora.id';

export async function seedDatabase(dataSource: DataSource): Promise<SeedSummary> {
  const userRepo = dataSource.getRepository(User);
  const zoneRepo = dataSource.getRepository(HazardZone);
  const reportRepo = dataSource.getRepository(Report);

  let demoUser = await userRepo.findOne({ where: { email: SEED_USER_EMAIL } });
  let userCreated = false;
  if (!demoUser) {
    demoUser = await userRepo.save(
      userRepo.create({
        name: 'Rani',
        email: SEED_USER_EMAIL,
        phone: '081234567890',
        password_hash: await hashPassword('lapora123'),
        role: UserRole.CITIZEN,
        is_public: true,
        notify_on_status: true,
        last_known_location: {
          type: 'Point',
          coordinates: [110.3695, -7.7956],
        },
      }),
    );
    userCreated = true;
  } else if (!demoUser.password_hash.startsWith('scrypt$')) {
    demoUser.password_hash = await hashPassword('lapora123');
    demoUser = await userRepo.save(demoUser);
  }

  let demoAdmin = await userRepo.findOne({ where: { email: SEED_ADMIN_EMAIL } });
  let adminCreated = false;
  if (!demoAdmin) {
    demoAdmin = await userRepo.save(
      userRepo.create({
        name: 'Admin Lapora',
        email: SEED_ADMIN_EMAIL,
        phone: '081100000001',
        password_hash: await hashPassword('admin123'),
        role: UserRole.ADMIN,
        is_public: false,
        notify_on_status: true,
      }),
    );
    adminCreated = true;
  }

  let demoOfficer = await userRepo.findOne({ where: { email: SEED_OFFICER_EMAIL } });
  let officerCreated = false;
  if (!demoOfficer) {
    demoOfficer = await userRepo.save(
      userRepo.create({
        name: 'Teknisi Lapangan',
        email: SEED_OFFICER_EMAIL,
        phone: '081100000002',
        password_hash: await hashPassword('teknisi123'),
        role: UserRole.OFFICER,
        is_public: false,
        notify_on_status: true,
      }),
    );
    officerCreated = true;
  }

  let hazardZonesInserted = 0;
  if ((await zoneRepo.count()) === 0) {
    const zones = [
      {
        created_by_id: demoUser.id,
        name: 'Bantaran Sungai Code',
        hazard_type: ReportCategory.DRAINAGE,
        severity: SeverityLevel.HIGH,
        center_point: { type: 'Point' as const, coordinates: [110.3614, -7.8062] },
        center_lat: -7.8062,
        center_lng: 110.3614,
        radius_meters: 800,
        alert_title: 'Waspada Genangan & Luapan Drainase',
        alert_message:
          'Area rawan luapan saluran drainase saat hujan deras. Bukan peringatan resmi.',
        evacuation_guide: 'Gunakan jalur alternatif di dataran yang lebih tinggi.',
        is_active: true,
      },
      {
        created_by_id: demoUser.id,
        name: 'Jalur Lereng Kaliurang Atas',
        hazard_type: ReportCategory.SIDEWALK,
        severity: SeverityLevel.HIGH,
        center_point: { type: 'Point' as const, coordinates: [110.4213, -7.7264] },
        center_lat: -7.7264,
        center_lng: 110.4213,
        radius_meters: 1200,
        alert_title: 'Waspada Kerusakan Bahu Jalan & Lereng',
        alert_message:
          'Area rawan amblas pada bahu jalan dan trotoar lereng. Bukan peringatan resmi.',
        evacuation_guide: 'Kurangi kecepatan dan jaga jarak dari tepi tebing.',
        is_active: true,
      },
    ];
    await zoneRepo.save(zones.map((zone) => zoneRepo.create(zone)));
    hazardZonesInserted = zones.length;
  }

  let reportsInserted = 0;
  if ((await reportRepo.count()) === 0) {
    const anchor = new Date('2026-11-14T09:41:00+07:00').getTime();
    const hour = 60 * 60 * 1000;
    const sampleReports = [
      {
        client_uuid: '11111111-1111-4111-8111-111111111101',
        reporter_id: demoUser.id,
        title: 'Jalan berlubang di Jl. Kaliurang',
        description:
          'Lubang cukup lebar, sekitar 40 cm. Ada genangan air sehingga lubang sulit terlihat malam hari.',
        category: ReportCategory.POTHOLE,
        severity: SeverityLevel.MEDIUM,
        status: ReportStatus.UNDER_REVIEW,
        location: { type: 'Point' as const, coordinates: [110.3701, -7.7938] },
        latitude: -7.7938,
        longitude: 110.3701,
        gps_accuracy_meters: 6,
        address_text: 'Jl. Kaliurang, Sleman',
        watermarked_image_url:
          'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?w=800',
        captured_at: new Date(anchor),
        synced_from_vault: false,
        is_public: true,
        notify_on_status: true,
      },
      {
        client_uuid: '11111111-1111-4111-8111-111111111102',
        reporter_id: demoUser.id,
        title: 'Lampu jalan mati di Jl. Affandi',
        description:
          'Dua tiang lampu mati sejak tiga hari. Jalur pejalan kaki gelap setelah pukul 18.00.',
        category: ReportCategory.STREETLIGHT,
        severity: SeverityLevel.MEDIUM,
        status: ReportStatus.SUBMITTED,
        location: { type: 'Point' as const, coordinates: [110.3929, -7.7816] },
        latitude: -7.7816,
        longitude: 110.3929,
        gps_accuracy_meters: 8,
        address_text: 'Jl. Affandi, Sleman',
        watermarked_image_url:
          'https://images.unsplash.com/photo-1513836279014-a89f7a76ae86?w=800',
        captured_at: new Date(anchor - 40 * hour),
        synced_from_vault: false,
        is_public: true,
        notify_on_status: true,
      },
      {
        client_uuid: '11111111-1111-4111-8111-111111111103',
        reporter_id: demoUser.id,
        title: 'Trotoar rusak di Jl. Gejayan',
        description:
          'Paving trotoar amblas sekitar 1 meter. Pengguna kursi roda harus turun ke jalan.',
        category: ReportCategory.SIDEWALK,
        severity: SeverityLevel.HIGH,
        status: ReportStatus.RESOLVED,
        location: { type: 'Point' as const, coordinates: [110.3861, -7.7763] },
        latitude: -7.7763,
        longitude: 110.3861,
        gps_accuracy_meters: 12,
        address_text: 'Jl. Gejayan, Sleman',
        watermarked_image_url:
          'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?w=800',
        captured_at: new Date(anchor - 150 * hour),
        synced_from_vault: false,
        is_public: true,
        notify_on_status: true,
      },
      {
        client_uuid: '11111111-1111-4111-8111-111111111104',
        reporter_id: demoUser.id,
        title: 'Drainase tersumbat di Jl. Magelang',
        description:
          'Saluran tersumbat sampah plastik. Air menggenang setiap hujan dan masuk ke halaman warga.',
        category: ReportCategory.DRAINAGE,
        severity: SeverityLevel.MEDIUM,
        status: ReportStatus.SUBMITTED,
        location: { type: 'Point' as const, coordinates: [110.3589, -7.7854] },
        latitude: -7.7854,
        longitude: 110.3589,
        gps_accuracy_meters: 9,
        address_text: 'Jl. Magelang, Yogyakarta',
        watermarked_image_url:
          'https://images.unsplash.com/photo-1547683905-f686c993aae5?w=800',
        captured_at: new Date(anchor - 290 * hour),
        synced_from_vault: false,
        is_public: true,
        notify_on_status: true,
      },
      {
        client_uuid: '11111111-1111-4111-8111-111111111105',
        reporter_id: demoUser.id,
        title: 'Fasilitas umum rusak di Jl. Malioboro',
        description:
          'Bangku taman patah dan baut menonjol. Berbahaya untuk anak-anak yang bermain di sekitarnya.',
        category: ReportCategory.PUBLIC_FACILITY,
        severity: SeverityLevel.LOW,
        status: ReportStatus.IN_PROGRESS,
        location: { type: 'Point' as const, coordinates: [110.3657, -7.7926] },
        latitude: -7.7926,
        longitude: 110.3657,
        gps_accuracy_meters: 5,
        address_text: 'Jl. Malioboro, Yogyakarta',
        watermarked_image_url:
          'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?w=800',
        captured_at: new Date(anchor - 400 * hour),
        synced_from_vault: false,
        is_public: true,
        notify_on_status: true,
      },
    ];
    await reportRepo.save(sampleReports.map((row) => reportRepo.create(row)));
    reportsInserted = sampleReports.length;
  }

  return { userCreated, adminCreated, officerCreated, hazardZonesInserted, reportsInserted };
}

@Injectable()
export class DatabaseSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DatabaseSeedService.name);

  constructor(private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.AUTO_SEED === 'false') return;
    const summary = await seedDatabase(this.dataSource);
    if (summary.hazardZonesInserted > 0 || summary.reportsInserted > 0) {
      this.logger.log(
        `Initial seed complete: +${summary.hazardZonesInserted} hazard_zones, +${summary.reportsInserted} reports`,
      );
    }
  }
}

async function runCliSeed(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(
      'DATABASE_URL belum diatur. Salin backend/.env.example ke backend/.env dan isi DATABASE_URL PostgreSQL/PostGIS.',
    );
    process.exit(1);
  }

  await ensurePostgisExtension(databaseUrl);

  const dataSource = new DataSource({
    type: 'postgres',
    url: databaseUrl,
    ssl: resolvePgSsl(databaseUrl),
    entities: DATABASE_ENTITIES,
    synchronize: process.env.NODE_ENV !== 'production',
  });

  await dataSource.initialize();
  try {
    const summary = await seedDatabase(dataSource);
    console.log('Seed selesai:', summary);
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  void runCliSeed();
}
