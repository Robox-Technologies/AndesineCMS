import { type AnyPgColumn, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { assets } from "./assets";
import { collections } from "./collections";
import { timestamps } from "./shared";

const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 50 }).notNull(),
  logoAssetID: uuid("logo_asset_id").references((): AnyPgColumn => assets.id, {
    onDelete: "restrict"
  }),
  deletingAt: timestamp("deleting_at", { withTimezone: true }),
  exampleCollectionID: uuid("example_collection_id").references((): AnyPgColumn => collections.id, {
    onDelete: "set null"
  }),
  ...timestamps
});

export { workspaces };
