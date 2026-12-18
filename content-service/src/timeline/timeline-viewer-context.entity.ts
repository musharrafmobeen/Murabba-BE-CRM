import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Last known timeline location for a logged-in user or a guest device. */
@Entity('timeline_viewer_context')
export class TimelineViewerContext {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** `user:<uuid>` or `device:<id>`. */
  @Column({ type: 'varchar', unique: true })
  viewerKey: string;

  @Column({ type: 'numeric', nullable: true })
  latitude: string | null;

  @Column({ type: 'numeric', nullable: true })
  longitude: string | null;

  @Column({ type: 'uuid', nullable: true })
  cityId: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
