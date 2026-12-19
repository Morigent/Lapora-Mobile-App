import { Injectable, MessageEvent } from '@nestjs/common';
import { filter, map, Observable, startWith, Subject } from 'rxjs';
import { Report, ReportStatus, ReportStatusLog, UserRole } from '../entities';

export type ReportEventType = 'report.created' | 'report.status_updated';

type InternalReportEvent = {
  type: ReportEventType;
  isPublic: boolean;
  reporterId: string;
  payload: Record<string, unknown>;
};

@Injectable()
export class ReportsEventsService {
  private readonly events$ = new Subject<InternalReportEvent>();

  emitCreated(report: Report): void {
    this.events$.next({
      type: 'report.created',
      isPublic: report.is_public,
      reporterId: report.reporter_id,
      payload: {
        id: report.id,
        title: report.title,
        category: report.category,
        severity: report.severity,
        status: report.status,
        latitude: Number(report.latitude),
        longitude: Number(report.longitude),
        created_at: report.created_at,
      },
    });
  }

  emitStatusUpdated(report: Report, log: ReportStatusLog): void {
    this.events$.next({
      type: 'report.status_updated',
      isPublic: report.is_public,
      reporterId: report.reporter_id,
      payload: {
        report_id: report.id,
        previous_status: log.previous_status as ReportStatus,
        new_status: log.new_status as ReportStatus,
        notes: log.notes,
        updated_at: report.updated_at,
      },
    });
  }

  streamFor(viewerId?: string, viewerRole?: UserRole): Observable<MessageEvent> {
    const isPrivileged =
      viewerRole === UserRole.ADMIN || viewerRole === UserRole.OFFICER;
    return this.events$.asObservable().pipe(
      filter(
        (event) =>
          isPrivileged ||
          event.isPublic ||
          (Boolean(viewerId) && event.reporterId === viewerId),
      ),
      map(
        (event): MessageEvent => ({
          type: event.type,
          data: event.payload,
        }),
      ),
      startWith<MessageEvent>({
        type: 'connected',
        data: { status: 'listening', at: new Date().toISOString() },
      }),
    );
  }
}
