import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Read-only mirror of user-service `follows` (shared Postgres). */
@Entity('follows')
export class FollowLink {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  followerId: string;

  @Column({ type: 'uuid' })
  followingId: string;
}
