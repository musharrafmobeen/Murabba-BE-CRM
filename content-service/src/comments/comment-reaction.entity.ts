import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/** LIKE plus a small emoji reaction set. One reaction per user per comment. */
export type ReactionType = 'LIKE' | 'LOVE' | 'LAUGH' | 'WOW' | 'SAD';

export const REACTION_TYPES: ReactionType[] = [
  'LIKE',
  'LOVE',
  'LAUGH',
  'WOW',
  'SAD',
];

@Entity('comment_reactions')
@Unique('UQ_comment_reactions_comment_user', ['commentId', 'userId'])
@Index('IDX_comment_reactions_comment', ['commentId'])
export class CommentReaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  commentId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar' })
  type: ReactionType;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
