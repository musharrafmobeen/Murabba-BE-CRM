import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PostFile } from './post-file.entity.js';
import { PostMedia } from './post-media.entity.js';

export type PostStatus = 'DRAFT' | 'PUBLISHED' | 'INACTIVE';
export type PostGoal = 'REACH' | 'MAP' | 'BROKERS';
export type LicenseIdType = 'NATIONAL_ID' | 'COMMERCIAL_REGISTRATION';
export type LicenseStatus =
  | 'PENDING'
  | 'VALID'
  | 'INVALID'
  | 'EXPIRED'
  | 'NOT_AVAILABLE';

@Entity('posts')
export class Post {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  advertiserId: string;

  @Column({ type: 'varchar', default: 'DRAFT' })
  status: PostStatus;

  @Column({ type: 'varchar', nullable: true })
  goal: PostGoal | null;

  @Column({ default: false })
  hasLicense: boolean;

  @Column({ type: 'varchar', nullable: true })
  licenseNumber: string | null;

  @Column({ type: 'varchar', nullable: true })
  licenseIdType: LicenseIdType | null;

  @Column({ type: 'varchar', nullable: true })
  licenseStatus: LicenseStatus | null;

  @Column({ type: 'varchar', nullable: true })
  propertyType: string | null;

  @Column({ type: 'varchar', nullable: true })
  adType: string | null;

  /** Property city (catalog). Not the advertiser residence city. */
  @Column({ type: 'uuid', nullable: true })
  cityId: string | null;

  /** Denormalized EN name from cities catalog for display. */
  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', nullable: true })
  district: string | null;

  @Column({ type: 'varchar', nullable: true })
  street: string | null;

  /** WGS84 latitude for map browsing (nullable until set). */
  @Column({ type: 'numeric', nullable: true })
  latitude: string | null;

  /** WGS84 longitude for map browsing (nullable until set). */
  @Column({ type: 'numeric', nullable: true })
  longitude: string | null;

  @Column({ type: 'numeric', nullable: true })
  areaSqm: string | null;

  @Column({ type: 'numeric', nullable: true })
  price: string | null;

  @Column({ default: false })
  priceNegotiable: boolean;

  @Column({ type: 'numeric', nullable: true })
  pricePerMeter: string | null;

  @Column({ type: 'varchar', nullable: true })
  propertyAge: string | null;

  @Column({ type: 'varchar', nullable: true })
  propertyUse: string | null;

  @Column({ type: 'int', nullable: true })
  rooms: number | null;

  @Column({ type: 'varchar', nullable: true })
  services: string | null;

  @Column({ type: 'varchar', nullable: true })
  facade: string | null;

  @Column({ type: 'varchar', nullable: true })
  obligations: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'uuid', nullable: true })
  coverMediaId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** Incremented by view tracking (sort: Most Viewed). */
  @Column({ type: 'int', default: 0 })
  viewCount: number;

  /** Incremented when a guest or logged-in user shares the video. */
  @Column({ type: 'int', default: 0 })
  shareCount: number;

  @OneToMany(() => PostMedia, (media) => media.post)
  media: PostMedia[];

  @OneToMany(() => PostFile, (file) => file.post)
  files: PostFile[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
