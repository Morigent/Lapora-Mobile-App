import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HazardZonesController } from './hazard-zones.controller';
import { HazardZonesService } from './hazard-zones.service';
import { ReportsController } from './reports.controller';
import { ReportsEventsService } from './reports-events.service';
import { ReportsService } from './reports.service';

@Module({
  imports: [AuthModule],
  controllers: [ReportsController, HazardZonesController],
  providers: [ReportsService, ReportsEventsService, HazardZonesService],
  exports: [ReportsService, ReportsEventsService, HazardZonesService],
})
export class ReportsModule {}
