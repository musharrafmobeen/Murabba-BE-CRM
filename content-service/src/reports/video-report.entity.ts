import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

export type ReportCategory =
  | 'SPAM_MISLEADING'
  | 'INAPPROPRIATE'
  | 'FRAUD_SCAM'
  | 'OTHER';

export const REPORT_CATEGORIES: ReportCategory[] = [
  'SPAM_MISLEADING',
  'INAPPROPRIATE',
  'FRAUD_SCAM',
  'OTHER',
];

export type ReportStatus = 'OPEN' | 'REVIEWED' | 'DISMISSED';

@Entity('video_reports')
@Unique('UQ_video_reports_video_reporter', ['videoId', 'reporterId'])
@Index('IDX_video_reports_video', ['videoId'])
@Index('IDX_video_reports_status_created', ['status', 'createdAt'])
@Index('IDX_video_reports_reporter_created', ['reporterId', 'createdAt'])
export class VideoReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Same as published post id (videoId === postId). */
  @Column({ type: 'uuid' })
  videoId: string;

  @Column({ type: 'uuid' })
  reporterId: string;

  @Column({ type: 'varchar' })
  category: ReportCategory;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'varchar', default: 'OPEN' })
  status: ReportStatus;

  @Column({ type: 'varchar', nullable: true })
  ip: string | null;

  @Column({ type: 'varchar', nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
