import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTimelineViewerContext1760000016000
  implements MigrationInterface
{
  name = 'CreateTimelineViewerContext1760000016000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "timeline_viewer_context" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "viewerKey" varchar NOT NULL,
        "latitude" numeric,
        "longitude" numeric,
        "cityId" uuid,
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_timeline_viewer_context_key" UNIQUE ("viewerKey")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "timeline_viewer_context"`);
  }
}
