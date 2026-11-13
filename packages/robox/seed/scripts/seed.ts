/**
 * Sets up the Ro/Box workspace's collections. Re-runnable: what exists is matched by slug path or
 * name and only changed when it differs. No content is created apart from the group settings.
 *
 *   pnpm seed [--dry-run]
 *
 * Reads the repo's `.env`: ANDESINE_ADMIN_KEY (an API key of the Ro/Box workspace with collections,
 * entries, publishing and roles access), and PUBLIC_API_HOST / PUBLIC_SECURE to reach the running
 * API (`pnpm dev`), unless ANDESINE_API_URL is set.
 *
 * 1. Ensures the root collections Resources, Resource Groups, Short Links and Community, with
 *    publishing on and their schemas (see `config.ts`).
 * 2. Ensures the Editor (no publishing) and Publisher roles.
 * 3. Ensures the resource groups: a collection under Resources and a published settings entry in
 *    Resource Groups for each.
 */
import { parseArgs } from "node:util";
import { AndesineAPIError, createClient, paginate } from "@andesine/sdk";
import {
  RESOURCE_GROUPS,
  RESOURCES,
  ROOT_COLLECTIONS,
  SEED_GROUPS,
  SEED_ROLES,
  type FieldSpec,
  type SchemaField
} from "./config";

type Client = ReturnType<typeof createClient>;

const { values: args } = parseArgs({
  // `pnpm seed -- --dry-run` passes the `--` through.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    "dry-run": { type: "boolean", default: false }
  }
});
const dryRun = args["dry-run"];
const summary = { created: 0, updated: 0, unchanged: 0, warnings: [] as string[] };
const log = (message: string) => console.log(message);
const warn = (message: string) => {
  summary.warnings.push(message);
  console.warn(`! ${message}`);
};
const isNotFound = (error: unknown) =>
  error instanceof AndesineAPIError && (error.status === 404 || error.code === "NOT_FOUND");

const ensureCollection = async (
  client: Client,
  name: string,
  slugPath: string,
  parentID?: string
): Promise<{ id: string }> => {
  try {
    return await client.collections.get({ collectionSlugPath: slugPath });
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  log(`+ collection ${slugPath}`);
  summary.created += 1;

  if (dryRun) return { id: `dry_${slugPath}` };

  return client.collections.create({ name, ...(parentID ? { parentID } : {}) });
};
const enablePublishing = async (client: Client, collectionID: string) => {
  if (dryRun) return;

  await client.publishing.setCollection({ collectionID, enabled: true, publish: false });
};
/** Gives the collection's own schema exactly these fields, keeping field IDs by label. */
const ensureSchema = async (
  client: Client,
  collectionID: string,
  name: string,
  specs: FieldSpec[]
) => {
  if (dryRun) return;

  const details = await client.schemas.get({ collectionID });
  const local = details.local ?? (await client.schemas.create({ collectionID }));
  const active = (local.draft?.fields ?? []) as SchemaField[];
  const byLabel = new Map(active.map((field) => [field.label, field]));
  const fields = specs.map((spec) => ({
    ...spec,
    id: byLabel.get(spec.label)?.id ?? crypto.randomUUID()
  })) as SchemaField[];
  const comparable = (list: SchemaField[]) =>
    JSON.stringify(list.map(({ id: _id, ...field }) => field));

  if (
    local.activeVersion &&
    !local.hasUnappliedChanges &&
    comparable(active) === comparable(fields)
  ) {
    summary.unchanged += 1;
    return;
  }

  const result = await client.schemas.apply({
    schemaID: local.id,
    confirmedDataLoss: true,
    name: "Ro/Box seed",
    definition: { formatVersion: 1, fields }
  });

  log(`~ schema of ${name}`);
  summary.updated += 1;
  if (result.migrationID) log(`  migrating ${result.totalEntries} entries`);
};
const listEntries = async (client: Client, collectionID: string) => {
  const entries: Array<{ id: string; name: string }> = [];

  if (dryRun && collectionID.startsWith("dry_")) return entries;

  for await (const entry of paginate((cursor) =>
    client.entries.list({ collectionID, limit: 100, ...(cursor ? { cursor } : {}) })
  )) {
    entries.push(entry);
  }

  return entries;
};
const entryMDX = (title: string, properties: Record<string, string>): string => {
  const lines = Object.entries(properties).map(
    ([name, value]) => `<Property name=${JSON.stringify(name)} value=${JSON.stringify(value)} />`
  );

  return `${[`# ${title}`, ...lines].join("\n\n")}\n`;
};
/** Name → value of each `<Property>`; the API adds attributes such as `type`, so compare these. */
const readProperties = (mdx: string): Map<string, string> => {
  const properties = new Map<string, string>();

  for (const [tag] of mdx.matchAll(/<Property\b[^>]*\/>/g)) {
    const name = /\bname=("(?:[^"\\]|\\.)*")/.exec(tag)?.[1];
    const value = /\bvalue=("(?:[^"\\]|\\.)*")/.exec(tag)?.[1];

    if (name)
      properties.set(JSON.parse(name) as string, value ? (JSON.parse(value) as string) : "");
  }

  return properties;
};
const sameProperties = (current: string, wanted: string): boolean => {
  const have = readProperties(current);
  const want = readProperties(wanted);

  return want.size === have.size && [...want].every(([name, value]) => have.get(name) === value);
};
/** Creates or updates an entry by name; returns its ID. */
const upsertEntry = async (
  client: Client,
  collectionID: string,
  existing: Map<string, { id: string }>,
  name: string,
  mdx: string
): Promise<string | null> => {
  const found = existing.get(name);

  if (dryRun) {
    log(`${found ? "=" : "+"} entry ${name}`);
    return null;
  }
  if (!found) {
    const entry = await client.entries.create({ collectionID, mdx });

    log(`+ entry ${name}`);
    summary.created += 1;

    return entry.id;
  }

  const current = await client.entries.get({ id: found.id, contentFormat: "mdx" });

  if (current.mdx && sameProperties(current.mdx, mdx)) {
    summary.unchanged += 1;
    return found.id;
  }

  await client.entries.update({
    id: found.id,
    mdx,
    expectedHash: current.hash,
    version: { name: "Ro/Box seed" }
  });
  log(`~ entry ${name}`);
  summary.updated += 1;

  return found.id;
};
const ensureRoles = async (client: Client) => {
  if (dryRun) return;

  let roles;

  try {
    roles = await client.roles.list({});
  } catch (error) {
    if (error instanceof AndesineAPIError && error.status === 403)
      return warn("The key can't manage roles (needs `roles`); skipped Editor and Publisher");
    throw error;
  }

  for (const spec of SEED_ROLES) {
    const role = roles.find(({ name }) => name.toLowerCase() === spec.name.toLowerCase());
    const permissions = [...spec.permissions];

    if (!role) {
      await client.roles.create({ name: spec.name, permissions });
      log(`+ role ${spec.name}`);
      summary.created += 1;
    } else if (
      role.permissions.length !== permissions.length ||
      !permissions.every((permission) => role.permissions.includes(permission))
    ) {
      await client.roles.update({ id: role.id, permissions });
      log(`~ role ${spec.name}: ${permissions.join(", ")}`);
      summary.updated += 1;
    }
  }
};

/** The local API from `.env`, unless ANDESINE_API_URL says otherwise. */
const getAPIURL = (): string => {
  if (process.env.ANDESINE_API_URL) return process.env.ANDESINE_API_URL;

  const host = process.env.PUBLIC_API_HOST;

  if (!host) throw new Error("Set PUBLIC_API_HOST in .env, or ANDESINE_API_URL");

  return `${["true", "1"].includes(process.env.PUBLIC_SECURE ?? "") ? "https" : "http"}://${host}`;
};

const seed = async (client: Client) => {
  const roots = new Map<string, { id: string }>();

  for (const root of ROOT_COLLECTIONS) {
    const collection = await ensureCollection(client, root.name, root.slugPath);

    roots.set(root.slugPath, collection);
    await enablePublishing(client, collection.id);
    await ensureSchema(client, collection.id, root.name, root.fields);
  }

  await ensureRoles(client);

  const resources = roots.get(RESOURCES.slugPath)!;
  const settings = roots.get(RESOURCE_GROUPS.slugPath)!;
  const settingsEntries = new Map(
    (await listEntries(client, settings.id)).map((entry) => [entry.name, entry])
  );
  const settingsIDs: string[] = [];

  // Created in display order; a new group goes last.
  for (const group of SEED_GROUPS) {
    await ensureCollection(
      client,
      group.title,
      `${RESOURCES.slugPath}/${group.slug}`,
      resources.id
    );

    const id = await upsertEntry(
      client,
      settings.id,
      settingsEntries,
      group.slug,
      entryMDX(group.slug, {
        Title: group.title,
        Tag: group.tag,
        Blurb: group.blurb,
        Accent: group.accent
      })
    );

    if (id) settingsIDs.push(id);
  }

  if (settingsIDs.length) {
    await client.publishing.bulkPublishEntries({
      channel: "published",
      entries: settingsIDs.map((entryID) => ({ entryID }))
    });
  }

  log(
    `\nDone${dryRun ? " (dry run)" : ""}: ${summary.created} created, ${summary.updated} updated, ` +
      `${summary.unchanged} unchanged, ${summary.warnings.length} warnings.`
  );
};
const main = async () => {
  const apiKey = process.env.ANDESINE_ADMIN_KEY;

  if (!apiKey)
    throw new Error("Set ANDESINE_ADMIN_KEY in .env to an API key of the Ro/Box workspace");

  const baseURL = getAPIURL();

  log(`Seeding through ${baseURL}`);
  await seed(createClient({ baseURL, apiKey, retries: 2 }));
};

await main();
