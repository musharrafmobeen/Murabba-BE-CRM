import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('video_shares')
@Index('IDX_video_shares_video_created', ['videoId', 'createdAt'])
@Index('IDX_video_shares_viewer_created', ['viewerId', 'createdAt'])
@Index('IDX_video_shares_device_created', ['deviceId', 'createdAt'])
export class VideoShare {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  videoId: string;

  @Column({ type: 'uuid' })
  advertiserId: string;

  @Column({ type: 'uuid', nullable: true })
  viewerId: string | null;

  @Column({ type: 'varchar', nullable: true })
  deviceId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
