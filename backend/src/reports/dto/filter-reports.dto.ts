import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  ReportCategory,
  ReportStatus,
  SeverityLevel,
} from '../../entities/enums';

export class FilterReportsDto {
  @ApiPropertyOptional({
    description:
      'Kata kunci pencarian judul atau deskripsi laporan (digunakan oleh RxJS debounce filter di aplikasi)',
    example: 'jalan ambles',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description: 'Filter berdasarkan kategori kerusakan atau bencana',
    enum: ReportCategory,
  })
  @IsOptional()
  @IsEnum(ReportCategory)
  category?: ReportCategory;

  @ApiPropertyOptional({
    description: 'Filter multi-kategori dipisah koma (misal: pothole,drainage)',
    enum: ReportCategory,
    isArray: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : Array.isArray(value)
        ? value
        : undefined,
  )
  @IsArray()
  @IsEnum(ReportCategory, { each: true })
  categories?: ReportCategory[];

  @ApiPropertyOptional({
    description: 'Filter berdasarkan tingkat keparahan',
    enum: SeverityLevel,
  })
  @IsOptional()
  @IsEnum(SeverityLevel)
  severity?: SeverityLevel;

  @ApiPropertyOptional({
    description: 'Filter berdasarkan status verifikasi dan penanganan',
    enum: ReportStatus,
  })
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @ApiPropertyOptional({
    description: 'Filter multi-status dipisah koma (misal: submitted,under_review)',
    enum: ReportStatus,
    isArray: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : Array.isArray(value)
        ? value
        : undefined,
  )
  @IsArray()
  @IsEnum(ReportStatus, { each: true })
  statuses?: ReportStatus[];

  @ApiPropertyOptional({
    description: 'Koordinat lintang (Latitude) pusat area pada Peta Interaktif',
    example: -7.978645,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({
    description: 'Koordinat bujur (Longitude) pusat area pada Peta Interaktif',
    example: 112.631784,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({
    description:
      'Radius pencarian spasial dari titik pusat peta dalam satuan meter (default: 5000 meter)',
    example: 5000,
    default: 5000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(50)
  @Max(100_000)
  radius_meters?: number = 5000;

  @ApiPropertyOptional({
    description: 'Rentang waktu laporan dalam hari terakhir (misal: 1, 7, 30)',
    example: 7,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(365)
  windowDays?: number;
}

