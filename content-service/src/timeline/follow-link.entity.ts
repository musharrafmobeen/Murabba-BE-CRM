import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Mirror of user-service `follows` (shared Postgres). Timeline deletes stale rows. */
@Entity('follows')
export class FollowLink {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  followerId: string;

  @Column({ type: 'uuid' })
  followingId: string;
}
