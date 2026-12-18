import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('users')
export class AuthUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  username: string;

  /** E.164 — used for Deal / WhatsApp (not exposed on public profile feeds). */
  @Column({ type: 'varchar', nullable: true })
  phone: string | null;

  @Column({ default: 0 })
  tokenVersion: number;

  @Column({ default: false })
  isAdvertiser: boolean;

  @Column({ type: 'varchar', nullable: true })
  displayName: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', nullable: true })
  photoPath: string | null;

  /** When false, Deal hides WhatsApp / phone from other users. */
  @Column({ default: true })
  contactVisible: boolean;

  @Column({ type: 'varchar', default: 'ACTIVE' })
  status: 'ACTIVE' | 'INACTIVE';
}
