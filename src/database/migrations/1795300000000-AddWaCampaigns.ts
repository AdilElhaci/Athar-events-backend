import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWaCampaigns1795300000000 implements MigrationInterface {
  name = 'AddWaCampaigns1795300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // One WhatsApp campaign number for the platform. workspaceId is always NULL (kept for parity with the Athar port).
    await queryRunner.query(`
      CREATE TABLE "wa_accounts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "workspace_id" uuid NULL,
        "waba_id" varchar(32) NOT NULL,
        "phone_number_id" varchar(32) NOT NULL,
        "app_id" varchar(32) NULL,
        "access_token_encrypted" text NOT NULL,
        "app_secret_encrypted" text NOT NULL,
        "verify_token_encrypted" text NOT NULL,
        "verify_token_hash" varchar(64) NOT NULL,
        "display_phone_number" varchar(32) NULL,
        "verified_name" varchar(200) NULL,
        "quality_rating" varchar(20) NULL,
        "daily_limit" int NOT NULL DEFAULT 250,
        "verified_at" timestamptz NULL,
        "last_webhook_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_accounts_phone_number_id" ON "wa_accounts" ("phone_number_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_accounts_verify_token_hash" ON "wa_accounts" ("verify_token_hash")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_accounts_workspace" ON "wa_accounts" ("workspace_id") WHERE "workspace_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_accounts_platform" ON "wa_accounts" ((true)) WHERE "workspace_id" IS NULL`,
    );

    await queryRunner.query(
      `CREATE TYPE "wa_campaigns_status_enum" AS ENUM('draft', 'scheduled', 'sending', 'paused', 'completed', 'cancelled', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "wa_recipients_status_enum" AS ENUM('pending', 'sending', 'sent', 'failed', 'skipped_opted_out', 'unknown')`,
    );
    await queryRunner.query(
      `CREATE TYPE "wa_delivery_status_enum" AS ENUM('none', 'sent', 'delivered', 'read', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "wa_opt_outs_reason_enum" AS ENUM('keyword', 'button', 'meta_stopped', 'manual')`,
    );
    await queryRunner.query(
      `CREATE TYPE "wa_inbound_type_enum" AS ENUM('text', 'button', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "wa_replies_state_enum" AS ENUM('sending', 'sent', 'failed', 'unknown')`,
    );
    await queryRunner.query(
      `CREATE TYPE "wa_media_state_enum" AS ENUM('pending', 'stored', 'failed', 'too_large')`,
    );

    // The template is copied onto the campaign when chosen, so later edits
    // in WhatsApp Manager do not change a running campaign.
    await queryRunner.query(`
      CREATE TABLE "wa_campaigns" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "workspace_id" uuid NULL,
        "name" varchar(150) NOT NULL,
        "template_name" varchar(512) NULL,
        "template_language" varchar(15) NULL,
        "template_category" varchar(20) NULL,
        "template_header_format" varchar(10) NULL,
        "template_header_text" varchar(60) NULL,
        "template_body" text NULL,
        "template_footer" varchar(60) NULL,
        "template_buttons" jsonb NOT NULL DEFAULT '[]',
        "body_parameters" jsonb NOT NULL DEFAULT '[]',
        "header_media_id" uuid NULL,
        "header_meta_media_id" varchar(128) NULL,
        "header_meta_media_uploaded_at" timestamptz NULL,
        "status" "wa_campaigns_status_enum" NOT NULL DEFAULT 'draft',
        "paused_reason" varchar(60) NULL,
        "scheduled_at" timestamptz NULL,
        "started_at" timestamptz NULL,
        "completed_at" timestamptz NULL,
        "total_recipients" int NOT NULL DEFAULT 0,
        "sent_count" int NOT NULL DEFAULT 0,
        "delivered_count" int NOT NULL DEFAULT 0,
        "read_count" int NOT NULL DEFAULT 0,
        "failed_count" int NOT NULL DEFAULT 0,
        "skipped_count" int NOT NULL DEFAULT 0,
        "replied_count" int NOT NULL DEFAULT 0,
        "created_by_id" uuid NOT NULL REFERENCES "users"("id"),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_campaigns_workspace_created_at" ON "wa_campaigns" ("workspace_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_campaigns_status_scheduled_at" ON "wa_campaigns" ("status", "scheduled_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "wa_campaign_recipients" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "campaign_id" uuid NOT NULL REFERENCES "wa_campaigns"("id") ON DELETE CASCADE,
        "phone" varchar(16) NOT NULL,
        "name" varchar(200) NULL,
        "variables" jsonb NOT NULL DEFAULT '{}',
        "status" "wa_recipients_status_enum" NOT NULL DEFAULT 'pending',
        "delivery_status" "wa_delivery_status_enum" NOT NULL DEFAULT 'none',
        "attempts" smallint NOT NULL DEFAULT 0,
        "last_error" varchar(60) NULL,
        "provider_message_id" varchar(128) NULL,
        "sent_at" timestamptz NULL,
        "delivered_at" timestamptz NULL,
        "read_at" timestamptz NULL,
        "failed_at" timestamptz NULL,
        "replied_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_campaign_recipients_campaign_phone" ON "wa_campaign_recipients" ("campaign_id", "phone")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_campaign_recipients_campaign_status" ON "wa_campaign_recipients" ("campaign_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_campaign_recipients_provider_message_id" ON "wa_campaign_recipients" ("provider_message_id")`,
    );

    // Opt-outs are per sender, like email suppressions.
    await queryRunner.query(`
      CREATE TABLE "wa_opt_outs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "workspace_id" uuid NULL,
        "phone" varchar(16) NOT NULL,
        "reason" "wa_opt_outs_reason_enum" NOT NULL,
        "campaign_id" uuid NULL REFERENCES "wa_campaigns"("id") ON DELETE SET NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_opt_outs_platform_phone" ON "wa_opt_outs" ("phone") WHERE "workspace_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_opt_outs_workspace_phone" ON "wa_opt_outs" ("workspace_id", "phone") WHERE "workspace_id" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "wa_inbound" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "account_id" uuid NOT NULL REFERENCES "wa_accounts"("id") ON DELETE CASCADE,
        "provider_message_id" varchar(128) NOT NULL,
        "context_message_id" varchar(128) NULL,
        "from_phone" varchar(16) NOT NULL,
        "profile_name" varchar(200) NULL,
        "type" "wa_inbound_type_enum" NOT NULL,
        "meta_type" varchar(20) NULL,
        "body" text NULL,
        "button_payload" varchar(128) NULL,
        "details" jsonb NULL,
        "campaign_id" uuid NULL REFERENCES "wa_campaigns"("id") ON DELETE SET NULL,
        "seen_at" timestamptz NULL,
        "received_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_inbound_provider_message_id" ON "wa_inbound" ("provider_message_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_inbound_account_phone" ON "wa_inbound" ("account_id", "from_phone")`,
    );

    await queryRunner.query(`
      CREATE TABLE "wa_replies" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "account_id" uuid NOT NULL REFERENCES "wa_accounts"("id") ON DELETE CASCADE,
        "sent_by_user_id" uuid NULL REFERENCES "users"("id") ON DELETE SET NULL,
        "request_id" uuid NOT NULL,
        "to_phone" varchar(16) NOT NULL,
        "message_type" varchar(20) NOT NULL DEFAULT 'text',
        "body" text NULL,
        "template_name" varchar(512) NULL,
        "template_language" varchar(15) NULL,
        "template_category" varchar(20) NULL,
        "state" "wa_replies_state_enum" NOT NULL DEFAULT 'sending',
        "delivery_status" "wa_delivery_status_enum" NOT NULL DEFAULT 'none',
        "provider_message_id" varchar(128) NULL,
        "error_code" varchar(60) NULL,
        "sent_at" timestamptz NULL,
        "delivered_at" timestamptz NULL,
        "read_at" timestamptz NULL,
        "failed_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_replies_request_id" ON "wa_replies" ("request_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_replies_account_phone" ON "wa_replies" ("account_id", "to_phone")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_replies_provider_message_id" ON "wa_replies" ("provider_message_id")`,
    );

    // Files kept in the database: inbound media, sent attachments, header images.
    await queryRunner.query(`
      CREATE TABLE "wa_media" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "account_id" uuid NOT NULL REFERENCES "wa_accounts"("id") ON DELETE CASCADE,
        "inbound_id" uuid NULL REFERENCES "wa_inbound"("id") ON DELETE CASCADE,
        "reply_id" uuid NULL REFERENCES "wa_replies"("id") ON DELETE CASCADE,
        "campaign_id" uuid NULL REFERENCES "wa_campaigns"("id") ON DELETE CASCADE,
        "meta_media_id" varchar(128) NULL,
        "mime_type" varchar(100) NOT NULL,
        "file_name" varchar(255) NULL,
        "size_bytes" int NULL,
        "data" bytea NULL,
        "state" "wa_media_state_enum" NOT NULL DEFAULT 'pending',
        "attempts" smallint NOT NULL DEFAULT 0,
        "claimed_at" timestamptz NULL,
        "error_code" varchar(60) NULL,
        "stored_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wa_media_inbound" ON "wa_media" ("inbound_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wa_media_pending" ON "wa_media" ("state", "created_at") WHERE "state" = 'pending'`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "wa_media"`);
    await queryRunner.query(`DROP TABLE "wa_replies"`);
    await queryRunner.query(`DROP TABLE "wa_inbound"`);
    await queryRunner.query(`DROP TABLE "wa_opt_outs"`);
    await queryRunner.query(`DROP TABLE "wa_campaign_recipients"`);
    await queryRunner.query(`DROP TABLE "wa_campaigns"`);
    await queryRunner.query(`DROP TABLE "wa_accounts"`);
    await queryRunner.query(`DROP TYPE "wa_media_state_enum"`);
    await queryRunner.query(`DROP TYPE "wa_replies_state_enum"`);
    await queryRunner.query(`DROP TYPE "wa_inbound_type_enum"`);
    await queryRunner.query(`DROP TYPE "wa_opt_outs_reason_enum"`);
    await queryRunner.query(`DROP TYPE "wa_delivery_status_enum"`);
    await queryRunner.query(`DROP TYPE "wa_recipients_status_enum"`);
    await queryRunner.query(`DROP TYPE "wa_campaigns_status_enum"`);
  }
}
