import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddContactVisible1760000006000 implements MigrationInterface {
  name = 'AddContactVisible1760000006000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "contactVisible" boolean NOT NULL DEFAULT true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "contactVisible"
    `);
  }
}
