import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('users')
export class AuthUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  username: string;

  @Column({ default: 0 })
  tokenVersion: number;

  @Column({ default: false })
  isAdvertiser: boolean;
}
