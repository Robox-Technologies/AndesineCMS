import {
  API_VERSION,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MAX_BULK_ITEMS
} from "@andesine/contracts/limits";
import { type instanceInfoType } from "@andesine/contracts/instance";
import type * as z from "zod";
import { config } from "#backend/lib/config";
import { getAssetStorageLimit } from "#backend/lib/assets/quota";
import { withAuthorization } from "#backend/lib/policy";

const getInstance = withAuthorization<
  Record<never, never>,
  undefined,
  z.infer<typeof instanceInfoType>
>({}, async () => ({
  apiVersion: API_VERSION,
  appURL: config.PUBLIC_APP_URL,
  features: {
    imageStorage: Boolean(config.ASSET_S3_BUCKET)
  },
  limits: {
    maxUploadBytes: config.ASSET_MAX_UPLOAD_BYTES,
    maxFileUploadBytes: config.ASSET_MAX_FILE_UPLOAD_BYTES,
    assetStorageBytes: getAssetStorageLimit(),
    defaultPageSize: DEFAULT_PAGE_SIZE,
    maxPageSize: MAX_PAGE_SIZE,
    maxBulkItems: MAX_BULK_ITEMS
  }
}));

export { getInstance };
