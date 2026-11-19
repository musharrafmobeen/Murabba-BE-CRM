import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVideoReports1760000009000 implements MigrationInterface {
  name = 'CreateVideoReports1760000009000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "video_reports" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "videoId" uuid NOT NULL,
        "reporterId" uuid NOT NULL,
        "category" varchar NOT NULL,
        "message" text,
        "status" varchar NOT NULL DEFAULT 'OPEN',
        "ip" varchar,
        "userAgent" varchar,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_video_reports_video_reporter" UNIQUE ("videoId", "reporterId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_video_reports_video" ON "video_reports" ("videoId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_video_reports_status_created" ON "video_reports" ("status", "createdAt" DESC)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "video_reports"`);
  }
}
