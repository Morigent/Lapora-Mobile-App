import type { MessageEvent } from '@nestjs/common';
import {
  Report,
  ReportCategory,
  ReportStatus,
  ReportStatusLog,
  SeverityLevel,
  UserRole,
} from '../entities';
import { ReportsEventsService } from './reports-events.service';

describe('ReportsEventsService (Real-Time SSE)', () => {
  it('broadcasts public report events to everyone and isolates private events to the reporter', () => {
    const events = new ReportsEventsService();
    const anonReceived: MessageEvent[] = [];
    const ownerReceived: MessageEvent[] = [];
    const otherReceived: MessageEvent[] = [];
    const adminReceived: MessageEvent[] = [];

    const s1 = events.streamFor(undefined).subscribe((e) => anonReceived.push(e));
    const s2 = events.streamFor('owner-1', UserRole.CITIZEN).subscribe((e) => ownerReceived.push(e));
    const s3 = events.streamFor('other-2', UserRole.CITIZEN).subscribe((e) => otherReceived.push(e));
    const s4 = events.streamFor('admin-1', UserRole.ADMIN).subscribe((e) => adminReceived.push(e));

    const baseReport = {
      id: 'rpt-pub',
      reporter_id: 'owner-1',
      title: 'Jalan berlubang',
      category: ReportCategory.POTHOLE,
      severity: SeverityLevel.HIGH,
      status: ReportStatus.SUBMITTED,
      latitude: -7.79,
      longitude: 110.37,
      is_public: true,
      created_at: new Date(),
      updated_at: new Date(),
    };

    const publicReport = baseReport as Report;
    const privateReport = {
      ...baseReport,
      id: 'rpt-priv',
      is_public: false,
    } as Report;

    events.emitCreated(publicReport);
    events.emitCreated(privateReport);
    events.emitStatusUpdated(privateReport, {
      previous_status: ReportStatus.SUBMITTED,
      new_status: ReportStatus.UNDER_REVIEW,
      notes: 'Diverifikasi',
    } as ReportStatusLog);

    s1.unsubscribe();
    s2.unsubscribe();
    s3.unsubscribe();
    s4.unsubscribe();

    expect(anonReceived).toHaveLength(2);
    expect(anonReceived[0].type).toBe('connected');
    expect(anonReceived[1].type).toBe('report.created');

    expect(otherReceived).toHaveLength(2);
    expect(ownerReceived).toHaveLength(4);
    expect(ownerReceived[3].type).toBe('report.status_updated');
    expect(adminReceived).toHaveLength(4);
  });
});
