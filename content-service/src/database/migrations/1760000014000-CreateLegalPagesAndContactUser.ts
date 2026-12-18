import type { MigrationInterface, QueryRunner } from 'typeorm';

const TERMS_EN = {
  menuLabel: 'Terms & Conditions',
  title: 'Terms & Conditions',
  body: 'These Terms & Conditions govern your use of the Metr app. By creating an account or using the service, you agree to follow applicable laws and our community guidelines. We may update these terms; continued use means you accept the latest version.',
};

const TERMS_AR = {
  menuLabel: 'الشروط والأحكام',
  title: 'الشروط والأحكام',
  body: 'تحكم هذه الشروط والأحكام استخدامك لتطبيق متر. بإنشاء حساب أو استخدام الخدمة، فإنك توافق على الالتزام بالقوانين المعمول بها وإرشادات مجتمعنا. قد نحدّث هذه الشروط؛ استمرار الاستخدام يعني قبولك لأحدث نسخة.',
};

const PRIVACY_EN = {
  menuLabel: 'Privacy Policy',
  title: 'Privacy Policy',
  body: 'We collect account and usage data needed to operate Metr (for example phone number, profile details, and support messages). Data is processed securely and is not sold. Contact support to request access or deletion where applicable under Saudi digital service standards.',
};

const PRIVACY_AR = {
  menuLabel: 'سياسة الخصوصية',
  title: 'سياسة الخصوصية',
  body: 'نجمع بيانات الحساب والاستخدام اللازمة لتشغيل متر (مثل رقم الجوال وتفاصيل الملف الشخصي ورسائل الدعم). تُعالج البيانات بشكل آمن ولا تُباع. تواصل مع الدعم لطلب الوصول أو الحذف حيث ينطبق ذلك وفق معايير الخدمات الرقمية في المملكة.',
};

export class CreateLegalPagesAndContactUser1760000014000
  implements MigrationInterface
{
  name = 'CreateLegalPagesAndContactUser1760000014000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "legal_pages" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "kind" varchar NOT NULL,
        "en" jsonb NOT NULL,
        "ar" jsonb NOT NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_legal_pages_kind_active"
      ON "legal_pages" ("kind", "isActive")
    `);

    await queryRunner.query(
      `
      INSERT INTO "legal_pages" ("kind", "en", "ar", "isActive")
      VALUES
        ('TERMS', $1::jsonb, $2::jsonb, true),
        ('PRIVACY', $3::jsonb, $4::jsonb, true)
      `,
      [
        JSON.stringify(TERMS_EN),
        JSON.stringify(TERMS_AR),
        JSON.stringify(PRIVACY_EN),
        JSON.stringify(PRIVACY_AR),
      ],
    );

    await queryRunner.query(`
      ALTER TABLE "contact_submissions"
      ADD COLUMN IF NOT EXISTS "userId" uuid NULL,
      ADD COLUMN IF NOT EXISTS "name" varchar NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_contact_submissions_userId"
      ON "contact_submissions" ("userId")
      WHERE "userId" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_contact_submissions_userId"`,
    );
    await queryRunner.query(`
      ALTER TABLE "contact_submissions"
      DROP COLUMN IF EXISTS "userId",
      DROP COLUMN IF EXISTS "name"
    `);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_legal_pages_kind_active"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "legal_pages"`);
  }
}
