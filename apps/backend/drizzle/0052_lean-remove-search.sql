DROP TABLE "asset_analyses" CASCADE;--> statement-breakpoint
DROP TYPE "public"."asset_analysis_status";--> statement-breakpoint
UPDATE "api_keys" SET "permissions" = array_remove("permissions"::text[], 'ai-answers')::"public"."key_permission"[] WHERE 'ai-answers' = ANY("permissions"::text[]);--> statement-breakpoint
ALTER TYPE "public"."key_permission" RENAME TO "key_permission_old";--> statement-breakpoint
CREATE TYPE "public"."key_permission" AS ENUM('entries', 'read:entries', 'versions', 'read:versions', 'publishing', 'read:publishing', 'collections', 'read:collections', 'memberships', 'read:memberships', 'roles', 'read:roles', 'webhooks', 'read:webhooks');--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "permissions" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "permissions" SET DATA TYPE "public"."key_permission"[] USING "permissions"::text[]::"public"."key_permission"[];--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "permissions" SET DEFAULT '{}'::"public"."key_permission"[];--> statement-breakpoint
DROP TYPE "public"."key_permission_old";--> statement-breakpoint
UPDATE "extensions" SET "permissions" = array_remove("permissions", 'ai-answers'::"public"."extension_permission");--> statement-breakpoint
ALTER TYPE "public"."extension_permission" RENAME TO "extension_permission_old";--> statement-breakpoint
CREATE TYPE "public"."extension_permission" AS ENUM('entries', 'read:entries', 'versions', 'read:versions', 'publishing', 'read:publishing', 'collections', 'read:collections', 'memberships', 'read:memberships', 'roles', 'read:roles', 'webhooks', 'read:webhooks', 'read:restricted_collections', 'publishable-keys');--> statement-breakpoint
ALTER TABLE "extensions" ALTER COLUMN "permissions" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "extensions" ALTER COLUMN "permissions" SET DATA TYPE "public"."extension_permission"[] USING "permissions"::text[]::"public"."extension_permission"[];--> statement-breakpoint
ALTER TABLE "extensions" ALTER COLUMN "permissions" SET DEFAULT '{}'::"public"."extension_permission"[];--> statement-breakpoint
DROP TYPE "public"."extension_permission_old";
