import { assetUploads, assets } from "@andesine/server/database";
import { getAssetReservationBytes } from "@andesine/server/assets";
import { requireAssetStorage } from "#backend/lib/assets/client";
import { config } from "#backend/lib/config";
import {
  loadEntryAuthorizationSources,
  type EntryAuthorizationSource,
  withAuthorization
} from "#backend/lib/policy";
import { getFileAssetFormat } from "@andesine/contracts/assets";
import { toAssetID, toUUID } from "@andesine/contracts/primitives";
import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { loadAssetWorkspace } from "#backend/lib/assets/access";
import { getAssetStorageLimit, getAssetStorageUsage } from "#backend/lib/assets/quota";

interface RegisterAssetInput {
  assetID: string;
  entryID: string;
  filename: string;
  byteSize: number;
  checksum: string;
}
interface RegisterAssetResult {
  assetID: string;
  expiresAt: string;
}

const registerAsset = withAuthorization<
  RegisterAssetInput,
  EntryAuthorizationSource[],
  RegisterAssetResult
>(
  {
    transaction: "locked-workspace",
    resolve: ({ database, workspaceID, input }) =>
      loadEntryAuthorizationSources({ database, workspaceID, entryIDs: [input.entryID] }),
    actions: ({ resolved }) => ({
      entries: resolved.map(({ collectionID }) => ({ action: "entry:update", collectionID }))
    })
  },
  async ({ database, workspaceID, input }) => {
    requireAssetStorage();
    await loadAssetWorkspace(database, workspaceID);
    const assetID = toUUID(input.assetID);
    const entryID = toUUID(input.entryID);
    const [existing] = await database
      .select({ asset: assets, upload: assetUploads })
      .from(assets)
      .leftJoin(assetUploads, eq(assetUploads.assetID, assets.id))
      .where(eq(assets.id, assetID));
    const filename = input.filename.trim();
    // A .pdf, .pptx or .docx name registers a file asset; the worker checks the bytes match.
    const isFile = Boolean(getFileAssetFormat(filename));
    const maxBytes = isFile ? config.ASSET_MAX_FILE_UPLOAD_BYTES : config.ASSET_MAX_UPLOAD_BYTES;

    if (input.byteSize > maxBytes) {
      throw new ORPCError("BAD_REQUEST", {
        message: isFile ? "File is too large" : "Image is too large",
        data: {
          maxBytes,
          hints: [
            isFile
              ? `PDF, PPTX and DOCX uploads are limited to ${maxBytes} bytes.`
              : `Image uploads are limited to ${maxBytes} bytes.`
          ]
        }
      });
    }
    let expiresAt = new Date(Date.now() + config.ASSET_UPLOAD_EXPIRY_HOURS * 3600_000);

    if (existing) {
      const matchesUpload =
        existing.asset.workspaceID === workspaceID &&
        existing.asset.filename === filename &&
        existing.upload?.entryID === entryID &&
        existing.upload.byteSize === input.byteSize &&
        existing.upload.expectedChecksum === input.checksum &&
        existing.upload.expiresAt > new Date() &&
        existing.asset.status === "pending";
      if (!matchesUpload) {
        throw new ORPCError("CONFLICT", {
          message: "This asset ID cannot be used for this upload",
          data: {
            hints: [
              "Register the upload with a new assetID. Reusing an ID requires the same entry, filename, size, checksum, and an unexpired pending upload."
            ]
          }
        });
      }
      expiresAt = existing.upload!.expiresAt;
    } else {
      const reservedBytes = getAssetReservationBytes(input.byteSize, isFile);
      const usedBytes = await getAssetStorageUsage(database, workspaceID);

      if (usedBytes + reservedBytes > getAssetStorageLimit()) {
        throw new ORPCError("FORBIDDEN", {
          message: "Workspace asset storage limit reached",
          data: {
            limitBytes: getAssetStorageLimit(),
            usedBytes,
            requiredBytes: reservedBytes,
            hints: [
              "Use a smaller file or ask a workspace administrator to review asset storage usage and limits. Image uploads reserve space for processed variants."
            ]
          }
        });
      }

      await database.insert(assets).values({ id: assetID, workspaceID, filename });
      await database.insert(assetUploads).values({
        assetID,
        workspaceID,
        entryID,
        byteSize: input.byteSize,
        expectedChecksum: input.checksum,
        reservedBytes,
        expiresAt
      });
    }

    return {
      assetID: toAssetID(assetID),
      expiresAt: expiresAt.toISOString()
    };
  }
);

export { registerAsset };
