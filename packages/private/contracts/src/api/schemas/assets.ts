import { assetStatusType, assetFileFormatType } from "../../assets/values";
import { assetDeliveryVariants } from "../../assets/variants";
import { publicID } from "../../primitives/id";
import * as z from "zod";

const assetVariantType = z.enum(assetDeliveryVariants);
const assetHeadersType = z.object({
  "Cache-Control": z.literal("private, no-store")
});
/** An image already in the workspace with the same content, found when importing a URL. */
const assetDuplicateType = z.object({
  assetID: publicID("ast"),
  entryID: publicID("ent"),
  entryName: z.string(),
  filename: z.string(),
  thumbnailURL: z.url(),
  width: z.number(),
  height: z.number()
});
const assetFileType = z.object({
  variant: assetVariantType,
  format: assetFileFormatType,
  byteSize: z.number(),
  width: z.number(),
  height: z.number(),
  url: z.url(),
  expiresAt: z.iso.datetime()
});
const assetDetailsType = z.object({
  assetID: publicID("ast"),
  filename: z.string(),
  status: assetStatusType,
  failureReason: z.string().nullable(),
  files: z.array(assetFileType)
});
const assetUploadRegistrationType = z.object({
  assetID: publicID("ast"),
  expiresAt: z.iso.datetime()
});

export {
  assetStatusType,
  assetFileFormatType,
  assetVariantType,
  assetHeadersType,
  assetDuplicateType,
  assetFileType,
  assetDetailsType,
  assetUploadRegistrationType
};
