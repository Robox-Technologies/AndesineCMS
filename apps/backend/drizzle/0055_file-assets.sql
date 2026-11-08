ALTER TYPE "public"."asset_file_format" ADD VALUE 'pdf';--> statement-breakpoint
ALTER TYPE "public"."asset_file_format" ADD VALUE 'pptx';--> statement-breakpoint
ALTER TYPE "public"."asset_file_format" ADD VALUE 'docx';--> statement-breakpoint
ALTER TABLE "asset_files" DROP CONSTRAINT "asset_files_dimensions_positive";--> statement-breakpoint
ALTER TABLE "asset_files" ADD CONSTRAINT "asset_files_dimensions_positive" CHECK (("asset_files"."width" > 0 and "asset_files"."height" > 0) or ("asset_files"."format"::text in ('pdf', 'pptx', 'docx') and "asset_files"."width" = 0 and "asset_files"."height" = 0));