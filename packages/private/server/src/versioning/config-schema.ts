import * as z from "zod";

const versionRetentionConfigSchema = z.object({
  VERSION_RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .default(30)
    .describe(
      "Number of days to keep automatic versions, publishing snapshots and webhook deliveries"
    )
});

export { versionRetentionConfigSchema };
