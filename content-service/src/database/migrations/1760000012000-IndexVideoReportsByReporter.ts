import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IndexVideoReportsByReporter1760000012000
  implements MigrationInterface
{
  name = 'IndexVideoReportsByReporter1760000012000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_video_reports_reporter_created"
      ON "video_reports" ("reporterId", "createdAt" DESC)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_video_reports_reporter_created"`,
    );
  }
}
