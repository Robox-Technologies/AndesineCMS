/**
 * Sets up the Garage asset store from compose.dev.yaml (or compose.yaml with --compose-file).
 * Safe to re-run.
 *
 *   pnpm services && pnpm storage:init
 *
 * Reads ASSET_S3_* and PUBLIC_APP_HOST from .env. It:
 * 1. gives the single node its storage role, once;
 * 2. imports the app's key (ASSET_S3_ACCESS_KEY_ID / ASSET_S3_SECRET_ACCESS_KEY) and creates the
 *    bucket (ASSET_S3_BUCKET);
 * 3. limits the key to reading and writing that bucket: not its owner, and no bucket creation;
 * 4. keeps the bucket private: no website access, and CORS only for GET/HEAD from the web app,
 *    which loads images through short-lived signed URLs;
 * 5. checks that a signed write and read work and that anonymous reads and listings are refused.
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: { "compose-file": { type: "string", default: "compose.dev.yaml" } }
});
const root = resolve(import.meta.dirname, "../../..");
const env = process.env;
const bucket = env.ASSET_S3_BUCKET;
const keyID = env.ASSET_S3_ACCESS_KEY_ID;
const secret = env.ASSET_S3_SECRET_ACCESS_KEY;
const endpoint = env.ASSET_S3_ENDPOINT;
const appOrigin = `${env.PUBLIC_SECURE === "true" ? "https" : "http"}://${env.PUBLIC_APP_HOST}`;

const fail = (message: string): never => {
  console.error(`✗ ${message}`);
  process.exit(1);
};

if (!bucket || !keyID || !secret || !endpoint || !env.PUBLIC_APP_HOST) {
  fail(
    "Set ASSET_S3_BUCKET, ASSET_S3_ENDPOINT, ASSET_S3_ACCESS_KEY_ID, ASSET_S3_SECRET_ACCESS_KEY " +
      "and PUBLIC_APP_HOST in .env. A new key pair:\n" +
      `  ASSET_S3_ACCESS_KEY_ID=GK${randomBytes(12).toString("hex")}\n` +
      `  ASSET_S3_SECRET_ACCESS_KEY=${randomBytes(32).toString("hex")}`
  );
}
// Garage's key formats; the secret is 256 random bits.
if (!/^GK[0-9a-f]{24}$/.test(keyID!)) fail("ASSET_S3_ACCESS_KEY_ID must be GK + 24 hex digits");
if (!/^[0-9a-f]{64}$/.test(secret!)) fail("ASSET_S3_SECRET_ACCESS_KEY must be 64 hex digits");

const garage = (...command: string[]): string => {
  return execFileSync(
    "docker",
    ["compose", "-f", args["compose-file"]!, "exec", "-T", "garage", "/garage", ...command],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
};
const tryGarage = (...command: string[]): string | null => {
  try {
    return garage(...command);
  } catch {
    return null;
  }
};

// 1. Storage role for the single node.
const status = garage("status");

if (status.includes("NO ROLE ASSIGNED")) {
  const nodeID = garage("node", "id", "-q").trim().split("@")[0]!;
  const version = Number(
    /Current cluster layout version: (\d+)/.exec(garage("layout", "show"))?.[1] ?? 0
  );

  garage("layout", "assign", "-z", "dc1", "-c", "10G", nodeID);
  garage("layout", "apply", "--version", String(version + 1));
  console.log(`+ layout: node ${nodeID.slice(0, 16)}`);
}

// 2. The app's key and the bucket.
if (!tryGarage("key", "info", keyID!)) {
  garage("key", "import", "--yes", "-n", "andesine-assets", keyID!, secret!);
  console.log(`+ key ${keyID}`);
}
if (!tryGarage("bucket", "info", bucket!)) {
  garage("bucket", "create", bucket!);
  console.log(`+ bucket ${bucket}`);
}

// 3 + 4. CORS is bucket configuration, so the key is its owner only while it's set.
garage("bucket", "allow", "--read", "--write", "--owner", bucket!, "--key", keyID!);

const client = new S3Client({
  region: env.ASSET_S3_REGION || "garage",
  endpoint,
  forcePathStyle: true,
  credentials: { accessKeyId: keyID!, secretAccessKey: secret! }
});

try {
  await client.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: [appOrigin],
            AllowedMethods: ["GET", "HEAD"],
            AllowedHeaders: ["*"],
            MaxAgeSeconds: 3600
          }
        ]
      }
    })
  );
} finally {
  garage("bucket", "deny", "--owner", bucket!, "--key", keyID!);
}
garage("bucket", "website", "--deny", bucket!);
garage("key", "deny", "--create-bucket", keyID!);
console.log(`= bucket ${bucket}: private; key ${keyID} reads and writes it; CORS for ${appOrigin}`);

// 5. Checks.
const probe = `storage-init-check/${randomBytes(8).toString("hex")}`;
const base = `${endpoint!.replace(/\/$/, "")}/${bucket}`;

await client.send(
  new PutObjectCommand({ Bucket: bucket, Key: probe, Body: "ok", ContentType: "text/plain" })
);

try {
  const read = await client.send(new GetObjectCommand({ Bucket: bucket, Key: probe }));
  const anonymousRead = await fetch(`${base}/${probe}`);
  const anonymousList = await fetch(`${base}?list-type=2`);
  const owner = await client
    .send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: [] } }))
    .then(() => true)
    .catch(() => false);

  if ((await read.Body?.transformToString()) !== "ok") fail("Signed read returned other bytes");
  if (anonymousRead.status !== 403) fail(`Anonymous read returned ${anonymousRead.status}`);
  if (anonymousList.status !== 403) fail(`Anonymous listing returned ${anonymousList.status}`);
  if (owner) fail("The app's key can change bucket settings");
  console.log("✓ signed read/write work; anonymous reads and listings are refused (403)");
  console.log("✓ the app's key can't change bucket settings or create buckets");
} finally {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: probe }));
}
