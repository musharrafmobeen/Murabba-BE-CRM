import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePosts1760000006000 implements MigrationInterface {
  name = 'CreatePosts1760000006000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "posts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "advertiserId" uuid NOT NULL,
        "status" varchar NOT NULL DEFAULT 'DRAFT',
        "goal" varchar,
        "hasLicense" boolean NOT NULL DEFAULT false,
        "licenseNumber" varchar,
        "licenseIdType" varchar,
        "licenseStatus" varchar,
        "propertyType" varchar,
        "adType" varchar,
        "city" varchar,
        "street" varchar,
        "areaSqm" numeric,
        "price" numeric,
        "priceNegotiable" boolean NOT NULL DEFAULT false,
        "pricePerMeter" numeric,
        "propertyAge" varchar,
        "propertyUse" varchar,
        "rooms" int,
        "services" varchar,
        "facade" varchar,
        "obligations" varchar,
        "description" text,
        "coverMediaId" uuid,
        "publishedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_posts_advertiserId" ON "posts" ("advertiserId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_posts_status" ON "posts" ("status")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "post_media" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "postId" uuid NOT NULL REFERENCES "posts"("id") ON DELETE CASCADE,
        "kind" varchar NOT NULL,
        "path" varchar NOT NULL,
        "originalName" varchar NOT NULL,
        "sizeBytes" int NOT NULL,
        "sortOrder" int NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_post_media_postId" ON "post_media" ("postId")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "post_files" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "postId" uuid NOT NULL REFERENCES "posts"("id") ON DELETE CASCADE,
        "path" varchar NOT NULL,
        "originalName" varchar NOT NULL,
        "sizeBytes" int NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_post_files_postId" ON "post_files" ("postId")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "post_files"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "post_media"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "posts"`);
  }
}
