import { versionRetentionConfigSchema } from "@andesine/server/versioning/config";
import { searchConfigSchema } from "@andesine/server/search/config";
import { assetConfigSchema } from "@andesine/server/assets/config";
import { encryptionConfigSchema } from "@andesine/server/security/config";
import { webhookDestinationConfigSchema } from "@andesine/server/webhooks/destination/config";
import * as z from "zod";
import { extensionsConfigSchema } from "@andesine/server/extensions/config";

const cookieDomain = z.preprocess(
  (value) => {
    if (typeof value !== "string") return value;

    return value.trim().toLowerCase().replace(/^\.+/, "") || undefined;
  },
  z
    .string()
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/
    )
    .optional()
);
const secret = z.string().trim().min(32, "SECRET must contain at least 32 characters");
const configSchema = z.object({
  NODE_ENV: z.string().optional().describe("Node environment"),
  // Hosts
  PUBLIC_API_HOST: z.string().describe("Public host of the API"),
  PUBLIC_APP_HOST: z.string().describe("Public host of the app"),
  PUBLIC_COOKIE_DOMAIN: cookieDomain.describe(
    "Domain to set for cookies in cross-subdomain setups"
  ),
  PUBLIC_SECURE: z
    .stringbool()
    .optional()
    .describe("Whether to use secure connections for public URLs"),
  TRUST_PROXY_HOPS: z.coerce
    .number()
    .int()
    .min(0)
    .default(0)
    .describe("Number of proxies in front of the API, to read client IPs from X-Forwarded-For"),
  ORIGIN_SECRET: z
    .string()
    .trim()
    .min(32, "ORIGIN_SECRET must contain at least 32 characters")
    .optional()
    .describe("Secret that the proxy adds as X-Origin-Secret; other requests are refused"),
  ...extensionsConfigSchema.shape,
  // Secrets
  SECRET: secret.describe("Secret for signing tokens and encrypting data"),
  ...encryptionConfigSchema.shape,
  ...webhookDestinationConfigSchema.shape,
  // Database
  DATABASE_URL: z.string().describe("PostgreSQL connection URL"),
  QUEUE_REDIS_URL: z.string().describe("Background job Redis connection URL"),
  REDIS_URL: z.string().describe("Redis connection URL"),
  // Search
  ...searchConfigSchema.shape,
  // Version retention
  ...versionRetentionConfigSchema.shape,
  ...assetConfigSchema.shape
});

export { configSchema };
