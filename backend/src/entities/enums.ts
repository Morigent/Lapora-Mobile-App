export enum UserRole {
  CITIZEN = 'CITIZEN',
  OFFICER = 'OFFICER',
  ADMIN = 'ADMIN',
}

export enum ReportCategory {
  POTHOLE = 'pothole',
  STREETLIGHT = 'streetlight',
  SIDEWALK = 'sidewalk',
  DRAINAGE = 'drainage',
  PUBLIC_FACILITY = 'public_facility',
}

export enum SeverityLevel {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
}

export enum ReportStatus {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  UNDER_REVIEW = 'under_review',
  IN_PROGRESS = 'in_progress',
  PENDING_CONFIRMATION = 'pending_confirmation',
  PENDING_REJECTION = 'pending_rejection',
  RESOLVED = 'resolved',
  REJECTED = 'rejected',
}

export enum GeofenceEventType {
  ENTER = 'ENTER',
  EXIT = 'EXIT',
  DWELL = 'DWELL',
}

