import 'dotenv/config';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import {
  DATABASE_ENTITIES,
  DatabaseSeedService,
  ensurePostgisExtension,
  resolvePgSsl,
} from './database/seed';
import { ReportsModule } from './reports/reports.module';

const isDatabaseConfigured = Boolean(process.env.DATABASE_URL);

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 60,
      },
    ]),
    AuthModule,
    ReportsModule,
    ...(isDatabaseConfigured
      ? [
          TypeOrmModule.forRootAsync({
            imports: [ConfigModule],
            inject: [ConfigService],
            useFactory: async (configService: ConfigService) => {
              const url = configService.getOrThrow<string>('DATABASE_URL');
              await ensurePostgisExtension(url);
              return {
                type: 'postgres' as const,
                url,
                ssl: resolvePgSsl(url),
                entities: DATABASE_ENTITIES,
                autoLoadEntities: true,
                synchronize:
                  configService.get<string>('NODE_ENV') !== 'production',
              };
            },
          }),
        ]
      : []),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    ...(isDatabaseConfigured ? [DatabaseSeedService] : []),
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
