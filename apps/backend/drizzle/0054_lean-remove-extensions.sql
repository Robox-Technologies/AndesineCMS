-- Extension webhooks and keys go with their extensions; deliveries cascade from the endpoints.
DELETE FROM "webhook_endpoints" WHERE "kind" = 'extension';--> statement-breakpoint
-- Publishable key values were public, so they must not survive as secret keys.
DELETE FROM "api_keys" WHERE "kind" = 'publishable' OR "extension_id" IS NOT NULL;--> statement-breakpoint
DROP TABLE "extension_active_views" CASCADE;--> statement-breakpoint
DROP TABLE "extension_configurations" CASCADE;--> statement-breakpoint
DROP TABLE "extension_development_versions" CASCADE;--> statement-breakpoint
DROP TABLE "extension_element_views" CASCADE;--> statement-breakpoint
DROP TABLE "extension_registry_keys" CASCADE;--> statement-breakpoint
DROP TABLE "extension_registry_versions" CASCADE;--> statement-breakpoint
DROP TABLE "extension_secrets" CASCADE;--> statement-breakpoint
DROP TABLE "extension_storage" CASCADE;--> statement-breakpoint
DROP TABLE "extensions" CASCADE;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP CONSTRAINT "webhook_endpoints_kind_valid";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP CONSTRAINT "webhook_endpoints_disabled_valid";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP CONSTRAINT "webhook_endpoints_secrets_valid";--> statement-breakpoint
ALTER TABLE "api_keys" DROP CONSTRAINT IF EXISTS "api_keys_extension_id_extensions_id_fk";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP CONSTRAINT IF EXISTS "webhook_endpoints_extension_fk";--> statement-breakpoint
UPDATE "roles" SET "permissions" = array_remove("permissions", 'extensions'::"public"."permission");--> statement-breakpoint
ALTER TYPE "public"."permission" RENAME TO "permission_old";--> statement-breakpoint
CREATE TYPE "public"."permission" AS ENUM('content', 'publishing', 'api_keys', 'read:api_keys', 'restricted_collections', 'read:restricted_collections', 'memberships', 'roles', 'webhooks', 'read:webhooks', 'workspace');--> statement-breakpoint
ALTER TABLE "roles" ALTER COLUMN "permissions" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "roles" ALTER COLUMN "permissions" SET DATA TYPE "public"."permission"[] USING "permissions"::text[]::"public"."permission"[];--> statement-breakpoint
ALTER TABLE "roles" ALTER COLUMN "permissions" SET DEFAULT '{}'::"public"."permission"[];--> statement-breakpoint
DROP TYPE "public"."permission_old";--> statement-breakpoint
DROP INDEX "api_keys_extension_id_idx";--> statement-breakpoint
DROP INDEX "webhook_endpoints_extension_webhook_unique";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "collection_ids";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "allowed_origins";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "encrypted_value";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "extension_id";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP COLUMN "extension_id";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP COLUMN "extension_webhook_id";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_disabled_valid" CHECK (("webhook_endpoints"."enabled" and "webhook_endpoints"."disabled_reason" is null) or (not "webhook_endpoints"."enabled" and "webhook_endpoints"."disabled_reason" in ('manual', 'failures')));--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_secrets_valid" CHECK (("webhook_endpoints"."deleted_at" is null and "webhook_endpoints"."current_secret_ciphertext" is not null and octet_length("webhook_endpoints"."current_secret_ciphertext") > 0) or ("webhook_endpoints"."deleted_at" is not null and not "webhook_endpoints"."enabled" and "webhook_endpoints"."current_secret_ciphertext" is null and "webhook_endpoints"."previous_secret_ciphertext" is null));--> statement-breakpoint
DROP TYPE "public"."key_kind";--> statement-breakpoint
DROP TYPE "public"."extension_disabled_reason";--> statement-breakpoint
DROP TYPE "public"."extension_permission";
