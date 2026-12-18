import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPostCoordinates1760000013000 implements MigrationInterface {
  name = 'AddPostCoordinates1760000013000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "posts"
      ADD COLUMN IF NOT EXISTS "latitude" numeric NULL,
      ADD COLUMN IF NOT EXISTS "longitude" numeric NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_posts_published_coords"
      ON "posts" ("status", "latitude", "longitude")
      WHERE "status" = 'PUBLISHED' AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_posts_published_coords"`);
    await queryRunner.query(`
      ALTER TABLE "posts"
      DROP COLUMN IF EXISTS "latitude",
      DROP COLUMN IF EXISTS "longitude"
    `);
  }
}
