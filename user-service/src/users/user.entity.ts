import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type UserStatus = 'ACTIVE' | 'INACTIVE';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  username: string;

  @Column({ unique: true })
  phone: string;

  @Column({ default: 0 })
  tokenVersion: number;

  @Column({ type: 'varchar', default: 'ACTIVE' })
  status: UserStatus;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  /** Username before soft-delete anonymization (for admin restore). */
  @Column({ type: 'varchar', nullable: true })
  previousUsername: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  termsAcceptedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  displayName: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', nullable: true })
  bio: string | null;

  @Column({ type: 'varchar', nullable: true })
  photoPath: string | null;

  @Column({ default: false })
  isAdvertiser: boolean;

  /**
   * When false, Deal contact (phone / WhatsApp) is hidden from other users.
   * Own profile still sees phone via /auth/me.
   */
  @Column({ default: true })
  contactVisible: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
