// `source` is in the upload's format (JPEG or PNG; WebP uploads deliver the display file).
// File assets (PDF, PPTX, DOCX) have only `source`: the uploaded bytes.
const assetDeliveryVariants = ["thumbnail", "display", "source"] as const;
export { assetDeliveryVariants };
