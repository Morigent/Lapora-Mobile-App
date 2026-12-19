import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ReportCategory, SeverityLevel } from '../../entities/enums';

export class CreateReportDto {
  @ApiProperty({
    description: 'Idempotency Key dari Scoped Storage Document Vault di HP',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  @IsNotEmpty()
  client_uuid: string;

  @ApiProperty({
    description: 'Judul laporan kerusakan atau mitigasi bencana',
    example: 'Jalan Ambles dan Retak Parah di Jl. Ijen Malang',
  })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({
    description: 'Deskripsi detail situasi kerusakan atau kondisi bencana',
    example:
      'Aspal jalan retak sedalam 30 cm setelah hujan lebat, sangat membahayakan pengendara roda dua.',
  })
  @IsString()
  @MinLength(20)
  @MaxLength(1000)
  description: string;

  @ApiProperty({
    description: 'Kategori laporan infrastruktur publik',
    enum: ReportCategory,
    example: ReportCategory.POTHOLE,
  })
  @IsEnum(ReportCategory)
  @IsNotEmpty()
  category: ReportCategory;

  @ApiProperty({
    description: 'Tingkat keparahan dampak (low, medium, high)',
    enum: SeverityLevel,
    example: SeverityLevel.HIGH,
  })
  @IsEnum(SeverityLevel)
  @IsNotEmpty()
  severity: SeverityLevel;

  @ApiProperty({
    description: 'Koordinat lintang (Latitude) lokasi laporan (-90 s.d. 90)',
    example: -7.978645,
  })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  @IsNotEmpty()
  latitude: number;

  @ApiProperty({
    description: 'Koordinat bujur (Longitude) lokasi laporan (-180 s.d. 180)',
    example: 112.631784,
  })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  @IsNotEmpty()
  longitude: number;

  @ApiPropertyOptional({
    description: 'Akurasi GPS perangkat dalam meter',
    example: 4.8,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000)
  gps_accuracy_meters?: number;

  @ApiPropertyOptional({
    description: 'Alamat hasil reverse-geocoding lokasi laporan',
    example: 'Jl. Kaliurang, Sleman',
  })
  @IsOptional()
  @IsString()
  address_text?: string;

  @ApiProperty({
    description:
      'Waktu pengambilan foto dalam format ISO8601 untuk validasi watermark kamera',
    example: '2026-11-17T07:15:00.000Z',
  })
  @IsISO8601()
  @IsNotEmpty()
  captured_at: string;

  @ApiPropertyOptional({
    description:
      'Menandai apakah laporan disinkronkan secara otomatis dari offline Scoped Storage Vault',
    example: false,
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true || value === 1 || value === '1')
  @IsBoolean()
  synced_from_vault?: boolean;

  @ApiPropertyOptional({
    description: 'Menentukan apakah laporan tampil di peta publik',
    example: true,
    default: true,
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined ? undefined : value === 'true' || value === true || value === 1 || value === '1',
  )
  @IsBoolean()
  is_public?: boolean;

  @ApiPropertyOptional({
    description: 'Menentukan apakah pelapor menerima notifikasi perubahan status',
    example: true,
    default: true,
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined ? undefined : value === 'true' || value === true || value === 1 || value === '1',
  )
  @IsBoolean()
  notify_on_status?: boolean;

  @ApiProperty({
    type: 'string',
    format: 'binary',
    description:
      'Berkas foto asli dengan watermark tamper-proof (koordinat, timestamp, hash)',
  })
  @IsOptional()
  watermarked_image?: any;
}

