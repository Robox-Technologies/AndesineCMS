import * as z from "zod";

const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 ** 2;
const DEFAULT_MAX_FILE_UPLOAD_BYTES = 25 * 1024 ** 2;
const assetStatusType = z.enum(["pending", "processing", "ready", "failed", "deleting"]);
const IMAGE_ASSET_FORMATS = ["jpeg", "png", "webp"] as const;
// Documents are stored as uploaded, with one `source` file and no image processing.
const FILE_ASSET_FORMATS = ["pdf", "pptx", "docx"] as const;
const assetFileFormatType = z.enum([...IMAGE_ASSET_FORMATS, ...FILE_ASSET_FORMATS]);

type AssetFileFormat = z.infer<typeof assetFileFormatType>;
type FileAssetFormat = (typeof FILE_ASSET_FORMATS)[number];

const ASSET_MIME_TYPES: Record<AssetFileFormat, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

const isFileAssetFormat = (format: string): format is FileAssetFormat => {
  return (FILE_ASSET_FORMATS as readonly string[]).includes(format);
};
/** The document format a filename claims, e.g. `plan.pdf` → `pdf`; null for images and others. */
const getFileAssetFormat = (filename: string): FileAssetFormat | null => {
  const extension = filename.trim().toLowerCase().split(".").pop() || "";

  return isFileAssetFormat(extension) ? extension : null;
};
const getAssetMimeType = (format: string): string => {
  return ASSET_MIME_TYPES[format as AssetFileFormat] || "application/octet-stream";
};

export {
  ASSET_MIME_TYPES,
  DEFAULT_MAX_FILE_UPLOAD_BYTES,
  DEFAULT_MAX_UPLOAD_BYTES,
  FILE_ASSET_FORMATS,
  IMAGE_ASSET_FORMATS,
  assetStatusType,
  assetFileFormatType,
  getAssetMimeType,
  getFileAssetFormat,
  isFileAssetFormat
};
export type { AssetFileFormat, FileAssetFormat };
