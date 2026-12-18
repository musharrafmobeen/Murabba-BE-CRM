import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('deal_clicks')
@Index('IDX_deal_clicks_video_created', ['videoId', 'createdAt'])
@Index('IDX_deal_clicks_viewer_created', ['viewerId', 'createdAt'])
export class DealClick {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  videoId: string;

  @Column({ type: 'uuid' })
  advertiserId: string;

  @Column({ type: 'uuid' })
  viewerId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
