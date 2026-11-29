import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PostTag } from './post-tag.entity.js';

@Entity('tags')
export class Tag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Normalized key for matching (lowercase slug). */
  @Column({ type: 'varchar', length: 80, unique: true })
  slug: string;

  @Column({ type: 'varchar', length: 80 })
  nameEn: string;

  @Column({ type: 'varchar', length: 80 })
  nameAr: string;

  @Column({ type: 'int', default: 0 })
  usageCount: number;

  @OneToMany(() => PostTag, (pt) => pt.tag)
  postTags: PostTag[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
