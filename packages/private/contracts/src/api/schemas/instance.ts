import * as z from "zod";

const instanceInfoType = z.object({
  apiVersion: z.string().describe("API contract version, not the server build version"),
  appURL: z.url().describe("URL of the web app; entries open at {appURL}/{workspaceID}/{entryID}"),
  features: z
    .object({
      imageStorage: z.boolean()
    })
    .describe("Configured availability; does not imply permission or current service health"),
  limits: z.object({
    maxUploadBytes: z.number().int().positive(),
    maxFileUploadBytes: z
      .number()
      .int()
      .positive()
      .describe("Limit for PDF, PPTX and DOCX uploads"),
    assetStorageBytes: z.number().int().positive(),
    defaultPageSize: z.number().int().positive(),
    maxPageSize: z.number().int().positive(),
    maxBulkItems: z.number().int().positive()
  })
});

export { instanceInfoType };
