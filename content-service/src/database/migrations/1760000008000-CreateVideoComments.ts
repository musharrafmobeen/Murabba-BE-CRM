import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVideoComments1760000008000 implements MigrationInterface {
  name = 'CreateVideoComments1760000008000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "video_comments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "videoId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "parentId" uuid,
        "body" text NOT NULL,
        "status" varchar NOT NULL DEFAULT 'ACTIVE',
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMPTZ
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_video_comments_video_created" ON "video_comments" ("videoId", "createdAt" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_video_comments_parent" ON "video_comments" ("parentId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_video_comments_user" ON "video_comments" ("userId")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "comment_reactions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "commentId" uuid NOT NULL REFERENCES "video_comments"("id") ON DELETE CASCADE,
        "userId" uuid NOT NULL,
        "type" varchar NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_comment_reactions_comment_user" UNIQUE ("commentId", "userId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_comment_reactions_comment" ON "comment_reactions" ("commentId")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "comment_reactions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "video_comments"`);
  }
}
