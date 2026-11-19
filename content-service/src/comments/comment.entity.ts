import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type CommentStatus = 'ACTIVE' | 'DELETED' | 'FLAGGED';

@Entity('video_comments')
@Index('IDX_video_comments_video_created', ['videoId', 'createdAt'])
@Index('IDX_video_comments_parent', ['parentId'])
export class VideoComment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Same as published post id (videoId === postId). */
  @Column({ type: 'uuid' })
  videoId: string;

  @Column({ type: 'uuid' })
  userId: string;

  /** Null = top-level comment. Set only for 1-level replies. */
  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'varchar', default: 'ACTIVE' })
  status: CommentStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
