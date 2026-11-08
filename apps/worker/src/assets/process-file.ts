import { type FileAssetFormat } from "@andesine/contracts/assets";
import { InvalidImageError, type ProcessedImageFile } from "./process-image";

const PDF_SIGNATURE = Buffer.from("%PDF-", "ascii");
const ZIP_SIGNATURE = Buffer.from("504b0304", "hex");
// Office Open XML packages are ZIP files. Entry names are stored uncompressed, so the main part
// of each format can be found in the bytes without unpacking.
const OFFICE_PARTS: Record<Exclude<FileAssetFormat, "pdf">, string> = {
  docx: "word/document.xml",
  pptx: "ppt/presentation.xml"
};
const FORMAT_NAMES: Record<FileAssetFormat, string> = {
  pdf: "a PDF",
  docx: "a Word document (.docx)",
  pptx: "a PowerPoint presentation (.pptx)"
};

/** Checks that the bytes are the document their file name claims. */
const getFileFormatError = (body: Buffer, format: FileAssetFormat): string | null => {
  const matches =
    format === "pdf"
      ? body.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)
      : body.subarray(0, ZIP_SIGNATURE.length).equals(ZIP_SIGNATURE) &&
        body.includes("[Content_Types].xml", 0, "ascii") &&
        body.includes(OFFICE_PARTS[format], 0, "ascii");

  return matches ? null : `This file is not ${FORMAT_NAMES[format]}`;
};
/** A document is stored as uploaded: one `source` file with no dimensions. */
const processFile = (body: Buffer, format: FileAssetFormat): ProcessedImageFile[] => {
  const error = getFileFormatError(body, format);

  if (error) throw new InvalidImageError(error);

  return [{ variant: "source", format, body, width: 0, height: 0 }];
};

export { getFileFormatError, processFile };
