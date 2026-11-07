DROP TABLE "stripe_webhook_events" CASCADE;--> statement-breakpoint
DROP TABLE "analytics_usage_cursor" CASCADE;--> statement-breakpoint
DROP TABLE "billing_periods" CASCADE;--> statement-breakpoint
DROP TABLE "daily_usage" CASCADE;--> statement-breakpoint
DROP TABLE "usage_ledger" CASCADE;--> statement-breakpoint
UPDATE "roles"
SET "permissions" = array_remove(
  array_remove("permissions", 'billing'::"public"."permission"),
  'read:billing'::"public"."permission"
);--> statement-breakpoint
ALTER TYPE "public"."permission" RENAME TO "permission_old";--> statement-breakpoint
CREATE TYPE "public"."permission" AS ENUM('content', 'publishing', 'api_keys', 'read:api_keys', 'restricted_collections', 'read:restricted_collections', 'memberships', 'roles', 'webhooks', 'read:webhooks', 'extensions', 'workspace');--> statement-breakpoint
ALTER TABLE "roles" ALTER COLUMN "permissions" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "roles" ALTER COLUMN "permissions" SET DATA TYPE "public"."permission"[] USING "permissions"::text[]::"public"."permission"[];--> statement-breakpoint
ALTER TABLE "roles" ALTER COLUMN "permissions" SET DEFAULT '{}'::"public"."permission"[];--> statement-breakpoint
DROP TYPE "public"."permission_old";--> statement-breakpoint
DROP INDEX "workspaces_customer_id_unique";--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "customer_id";--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "subscription_status";--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "subscription_plan";--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "subscription_data";--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "subscription_expires_at";--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "spending_limit";--> statement-breakpoint
DROP TYPE "public"."webhook_status";--> statement-breakpoint
DROP TYPE "public"."delivery_status";--> statement-breakpoint
DROP TYPE "public"."usage_meter";