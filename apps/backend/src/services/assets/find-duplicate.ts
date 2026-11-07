import { assets, entries, entryAssets } from "@andesine/server/database";
import { loadAssetWorkspace } from "#backend/lib/assets/access";
import { withAuthorization } from "#backend/lib/policy";
import { toAssetID, toEntryID, toUUID } from "@andesine/contracts/primitives";
import { ORPCError } from "@orpc/server";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { getAsset } from "./get";

interface AssetDuplicate {
  assetID: string;
  entryID: string;
  entryName: string;
  filename: string;
  thumbnailURL: string;
  width: number;
  height: number;
}

/** A ready image with the same source checksum in an entry the caller can read. */
const findDuplicateAsset = withAuthorization<
  { checksum: string },
  undefined,
  AssetDuplicate | null
>(
  { tree: true, permissions: { session: true, key: ["read:entries", "read:collections"] } },
  async ({ database, workspaceID, authorization, input, auth }) => {
    await loadAssetWorkspace(database, workspaceID);

    const collectionIDs = authorization.collections
      .filter(({ id }) => authorization.canEntry(id, "entry:read"))
      .map(({ id }) => toUUID(id));

    if (!collectionIDs.length && !authorization.canEntry(null, "entry:read")) return null;

    const sources = await database
      .selectDistinctOn([assets.id], {
        assetID: assets.id,
        entryID: entries.id,
        entryName: entries.name
      })
      .from(assets)
      .innerJoin(entryAssets, eq(entryAssets.assetID, assets.id))
      .innerJoin(entries, eq(entries.id, entryAssets.entryID))
      .where(
        and(
          eq(assets.sourceChecksum, input.checksum),
          eq(assets.workspaceID, workspaceID),
          eq(entries.workspaceID, workspaceID),
          eq(assets.status, "ready"),
          isNull(entries.deletedAt),
          isNull(entryAssets.pendingUntil),
          or(
            collectionIDs.length ? inArray(entries.collectionID, collectionIDs) : undefined,
            authorization.canEntry(null, "entry:read") ? isNull(entries.collectionID) : undefined
          )
        )
      )
      .orderBy(assets.id, entries.id)
      .limit(1);
    const [source] = sources;

    if (!source) return null;

    try {
      // Recheck access and current references before signing a thumbnail URL.
      const details = await getAsset({
        assetID: toAssetID(source.assetID),
        entryID: toEntryID(source.entryID),
        auth
      });
      const thumbnail = details.files.find(({ variant }) => variant === "thumbnail");
      const display = details.files.find(({ variant }) => variant === "display");

      if (!thumbnail || !display) return null;

      return {
        assetID: details.assetID,
        entryID: toEntryID(source.entryID),
        entryName: source.entryName,
        filename: details.filename,
        thumbnailURL: thumbnail.url,
        width: display.width,
        height: display.height
      };
    } catch (error) {
      if (error instanceof ORPCError && ["NOT_FOUND", "FORBIDDEN"].includes(error.code)) {
        return null;
      }

      throw error;
    }
  }
);

export { findDuplicateAsset };
export type { AssetDuplicate };
