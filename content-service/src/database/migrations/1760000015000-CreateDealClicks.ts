import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDealClicks1760000015000 implements MigrationInterface {
  name = 'CreateDealClicks1760000015000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Shared users table (owned by user-service); add if missing when content migrates alone.
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "contactVisible" boolean NOT NULL DEFAULT true
    `);
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "phone" varchar,
      ADD COLUMN IF NOT EXISTS "city" varchar
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "deal_clicks" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "videoId" uuid NOT NULL,
        "advertiserId" uuid NOT NULL,
        "viewerId" uuid NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_deal_clicks_video_created"
      ON "deal_clicks" ("videoId", "createdAt")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_deal_clicks_viewer_created"
      ON "deal_clicks" ("viewerId", "createdAt")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_deal_clicks_viewer_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_deal_clicks_video_created"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "deal_clicks"`);
    // Do not drop users.contactVisible / phone / city — owned by user-service.
  }
}
