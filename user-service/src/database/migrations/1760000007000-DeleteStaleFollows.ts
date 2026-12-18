import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DeleteStaleFollows1760000007000 implements MigrationInterface {
  name = 'DeleteStaleFollows1760000007000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "follows" f
      USING "users" u
      WHERE f."followingId" = u."id"
        AND (u."isAdvertiser" = false OR u."status" <> 'ACTIVE')
    `);
  }

  public async down(): Promise<void> {
    // Follow rows removed for non-advertisers cannot be restored.
  }
}
