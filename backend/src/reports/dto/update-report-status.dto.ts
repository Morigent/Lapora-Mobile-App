import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ReportStatus } from '../../entities/enums';

export class UpdateReportStatusDto {
  @ApiProperty({
    description: 'Status penanganan terbaru laporan',
    enum: ReportStatus,
    example: ReportStatus.UNDER_REVIEW,
  })
  @IsEnum(ReportStatus)
  @IsNotEmpty()
  status: ReportStatus;

  @ApiPropertyOptional({
    description: 'Catatan verifikasi atau progres perbaikan dari petugas',
    example: 'Tim lapangan sedang menuju lokasi untuk survei.',
  })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({
    description: 'URL foto bukti penyelesaian perbaikan (opsional)',
  })
  @IsOptional()
  @IsString()
  resolution_image_url?: string;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Unggahan foto bukti lapangan dari Teknisi atau Admin (opsional)',
  })
  @IsOptional()
  resolution_image?: any;
}
