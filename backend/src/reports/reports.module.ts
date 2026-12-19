import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HazardZonesController } from './hazard-zones.controller';
import { HazardZonesService } from './hazard-zones.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [AuthModule],
  controllers: [ReportsController, HazardZonesController],
  providers: [ReportsService, HazardZonesService],
  exports: [ReportsService, HazardZonesService],
})
export class ReportsModule {}
