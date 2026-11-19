import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

@Entity('video_likes')
@Unique('UQ_video_likes_video_user', ['videoId', 'userId'])
@Index('IDX_video_likes_user_created', ['userId', 'createdAt'])
@Index('IDX_video_likes_video', ['videoId'])
export class VideoLike {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Same as published post id (videoId === postId). */
  @Column({ type: 'uuid' })
  videoId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
