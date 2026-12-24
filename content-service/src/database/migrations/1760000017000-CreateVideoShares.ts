import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVideoShares1760000017000 implements MigrationInterface {
  name = 'CreateVideoShares1760000017000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE posts
      ADD COLUMN IF NOT EXISTS "shareCount" int NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "video_shares" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "videoId" uuid NOT NULL,
        "advertiserId" uuid NOT NULL,
        "viewerId" uuid,
        "deviceId" varchar,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_video_shares_video_created"
      ON "video_shares" ("videoId", "createdAt")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_video_shares_viewer_created"
      ON "video_shares" ("viewerId", "createdAt")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_video_shares_device_created"
      ON "video_shares" ("deviceId", "createdAt")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_video_shares_device_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_video_shares_viewer_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_video_shares_video_created"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "video_shares"`);
    await queryRunner.query(
      `ALTER TABLE posts DROP COLUMN IF EXISTS "shareCount"`,
    );
  }
}
