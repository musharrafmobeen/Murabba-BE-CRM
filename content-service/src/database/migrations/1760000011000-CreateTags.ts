import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTags1760000011000 implements MigrationInterface {
  name = 'CreateTags1760000011000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS tags (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        slug varchar(80) NOT NULL UNIQUE,
        "nameEn" varchar(80) NOT NULL,
        "nameAr" varchar(80) NOT NULL,
        "usageCount" int NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS post_tags (
        "postId" uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        "tagId" uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY ("postId", "tagId")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_post_tags_tag ON post_tags ("tagId")
    `);

    await queryRunner.query(`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS "viewCount" int NOT NULL DEFAULT 0
    `);

    // Seed common property tags (EN/AR)
    await queryRunner.query(`
      INSERT INTO tags (id, slug, "nameEn", "nameAr", "usageCount")
      VALUES
        (gen_random_uuid(), 'villa', 'Villa', 'فيلا', 0),
        (gen_random_uuid(), 'apartment', 'Apartment', 'شقة', 0),
        (gen_random_uuid(), 'garden', 'Garden', 'حديقة', 0),
        (gen_random_uuid(), 'pool', 'Pool', 'مسبح', 0),
        (gen_random_uuid(), 'furnished', 'Furnished', 'مفروش', 0),
        (gen_random_uuid(), 'sea-view', 'Sea View', 'إطلالة بحرية', 0),
        (gen_random_uuid(), 'parking', 'Parking', 'موقف سيارات', 0),
        (gen_random_uuid(), 'new', 'New', 'جديد', 0),
        (gen_random_uuid(), 'investment', 'Investment', 'استثمار', 0),
        (gen_random_uuid(), 'family', 'Family', 'عائلي', 0)
      ON CONFLICT (slug) DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE posts DROP COLUMN IF EXISTS "viewCount"`);
    await queryRunner.query(`DROP TABLE IF EXISTS post_tags`);
    await queryRunner.query(`DROP TABLE IF EXISTS tags`);
  }
}
