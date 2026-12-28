import { DataSource } from 'typeorm';
import {
  HazardZone,
  Report,
  ReportCategory,
  ReportStatus,
  SeverityLevel,
  User,
} from '../entities';
import { resolvePgSsl, seedDatabase } from './seed';

describe('database PostGIS config & initial seeder', () => {
  it('disables SSL for localhost URLs and enables it for remote hosts unless overridden', () => {
    expect(resolvePgSsl('postgresql://postgres:pw@localhost:5432/lapora', undefined)).toBe(false);
    expect(resolvePgSsl('postgresql://postgres:pw@127.0.0.1:5432/lapora', undefined)).toBe(false);
    expect(
      resolvePgSsl('postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres', undefined),
    ).toEqual({ rejectUnauthorized: false });
    expect(resolvePgSsl('postgresql://postgres:pw@localhost:5432/lapora', 'true')).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('inserts demo user, hazard_zones, and aligned reports when tables are empty, then stays idempotent', async () => {
    const users: Partial<User>[] = [];
    const zones: Partial<HazardZone>[] = [];
    const reports: Partial<Report>[] = [];

    const mockDataSource = {
      getRepository(entity: unknown) {
        if (entity === User) {
          return {
            findOne: jest.fn(
              async ({ where }: { where: { email?: string } }) =>
                users.find((u) => u.email === where.email) ?? null,
            ),
            create: jest.fn((input: Partial<User>) => ({
              id: `user-seed-${users.length + 1}`,
              ...input,
            })),
            save: jest.fn(async (input: Partial<User>) => {
              users.push(input);
              return input;
            }),
          };
        }
        if (entity === HazardZone) {
          return {
            count: jest.fn(async () => zones.length),
            create: jest.fn((input: Partial<HazardZone>) => input),
            save: jest.fn(async (rows: Partial<HazardZone>[]) => {
              zones.push(...rows);
              return rows;
            }),
          };
        }
        if (entity === Report) {
          return {
            count: jest.fn(async () => reports.length),
            create: jest.fn((input: Partial<Report>) => input),
            save: jest.fn(async (rows: Partial<Report>[]) => {
              reports.push(...rows);
              return rows;
            }),
          };
        }
        throw new Error('Unexpected repository');
      },
    } as unknown as DataSource;

    const firstRun = await seedDatabase(mockDataSource);
    expect(firstRun).toEqual({
      userCreated: true,
      adminCreated: true,
      officerCreated: true,
      hazardZonesInserted: 2,
      reportsInserted: 5,
    });

    expect(reports.map((r) => r.category)).toEqual([
      ReportCategory.POTHOLE,
      ReportCategory.STREETLIGHT,
      ReportCategory.SIDEWALK,
      ReportCategory.DRAINAGE,
      ReportCategory.PUBLIC_FACILITY,
    ]);
    expect(reports.every((r) => r.is_public === true && r.notify_on_status === true)).toBe(true);
    expect(reports[0]?.status).toBe(ReportStatus.UNDER_REVIEW);
    expect(reports[2]?.severity).toBe(SeverityLevel.HIGH);

    const secondRun = await seedDatabase(mockDataSource);
    expect(secondRun).toEqual({
      userCreated: false,
      adminCreated: false,
      officerCreated: false,
      hazardZonesInserted: 0,
      reportsInserted: 0,
    });
    expect(zones).toHaveLength(2);
    expect(reports).toHaveLength(5);
  });
});
