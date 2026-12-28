import {
  Controller,
  Get,
  Inject,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @Optional() @Inject(DataSource) private readonly dataSource?: DataSource,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('api/health')
  @SkipThrottle()
  @ApiTags('Health')
  @ApiOperation({ summary: 'Health check server dan konektivitas PostgreSQL' })
  @ApiResponse({ status: 200, description: 'Server sehat.' })
  @ApiResponse({ status: 503, description: 'Database tidak dapat dijangkau.' })
  async getHealth() {
    let database: 'up' | 'not_configured' = 'not_configured';

    if (this.dataSource?.isInitialized) {
      try {
        await this.dataSource.query('SELECT 1');
        database = 'up';
      } catch {
        throw new ServiceUnavailableException({
          status: 'error',
          database: 'down',
          timestamp: new Date().toISOString(),
        });
      }
    }

    return {
      status: 'ok',
      database,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
