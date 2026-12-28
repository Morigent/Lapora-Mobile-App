import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('GET /api/health', () => {
    it('returns ok with database not_configured when no DataSource is provided', async () => {
      const res = await appController.getHealth();
      expect(res.status).toBe('ok');
      expect(res.database).toBe('not_configured');
    });

    it('returns database up when DataSource responds to SELECT 1', async () => {
      const ds = {
        isInitialized: true,
        query: jest.fn(async () => [{ '?column?': 1 }]),
      } as unknown as DataSource;
      const ctrl = new AppController(new AppService(), ds);

      const res = await ctrl.getHealth();
      expect(res.status).toBe('ok');
      expect(res.database).toBe('up');
    });

    it('throws 503 when DataSource query fails', async () => {
      const ds = {
        isInitialized: true,
        query: jest.fn(async () => {
          throw new Error('connection lost');
        }),
      } as unknown as DataSource;
      const ctrl = new AppController(new AppService(), ds);

      await expect(ctrl.getHealth()).rejects.toThrow(ServiceUnavailableException);
    });
  });
});
