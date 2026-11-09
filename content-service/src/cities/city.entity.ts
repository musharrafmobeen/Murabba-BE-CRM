import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('cities')
export class City {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  code: string;

  @Column()
  nameEn: string;

  @Column()
  nameAr: string;

  /** Extra spellings / short forms for autocomplete (deduped by city id). */
  @Column({ type: 'text', array: true, default: '{}' })
  aliases: string[];

  @Column({ default: true })
  isActive: boolean;
}
