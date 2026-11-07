DROP TABLE "passkeys" CASCADE;--> statement-breakpoint
ALTER TABLE "workspaces" DROP CONSTRAINT "workspaces_example_collection_id_collections_id_fk";
--> statement-breakpoint
ALTER TABLE "workspaces" DROP COLUMN "example_collection_id";