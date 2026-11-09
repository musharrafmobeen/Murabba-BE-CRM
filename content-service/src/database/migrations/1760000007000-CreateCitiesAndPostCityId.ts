import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCitiesAndPostCityId1760000007000
  implements MigrationInterface
{
  name = 'CreateCitiesAndPostCityId1760000007000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cities" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "code" varchar NOT NULL UNIQUE,
        "nameEn" varchar NOT NULL,
        "nameAr" varchar NOT NULL,
        "aliases" text[] NOT NULL DEFAULT '{}',
        "isActive" boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cities_nameEn" ON "cities" (LOWER("nameEn"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cities_nameAr" ON "cities" ("nameAr")`,
    );

    await queryRunner.query(`
      ALTER TABLE "posts"
        ADD COLUMN IF NOT EXISTS "cityId" uuid,
        ADD COLUMN IF NOT EXISTS "district" varchar
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_posts_cityId" ON "posts" ("cityId")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "posts" DROP COLUMN IF EXISTS "district"`,
    );
    await queryRunner.query(
      `ALTER TABLE "posts" DROP COLUMN IF EXISTS "cityId"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "cities"`);
  }
}
