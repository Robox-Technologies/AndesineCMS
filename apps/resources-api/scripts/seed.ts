/**
 * Re-runnable seed for the Resources CMS.
 *
 *   pnpm --filter @robox/resources-api seed -- --site ../website [--site-url https://robox.com.au]
 *     [--webhook-url https://resources.example.com/v1/hooks/andesine] [--no-publish] [--dry-run]
 *
 * Env: ANDESINE_API_URL, ANDESINE_ADMIN_KEY (collections, entries, publishing, webhooks, read:*).
 *
 * 1. Ensures `Resources` and `Resource Groups`, publishing on both, and their schemas.
 * 2. Ensures the three groups (collection + settings entry), in order.
 * 3. Imports `src/features/docs/articles/<group>/<slug>.md` from the website repo, in frontmatter
 *    order, and checks each body round-trips unchanged through the Ro/Box Markdown exporter.
 * 4. Optionally creates the rebuild webhook.
 * Existing content is matched by name and updated only when it differs.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AndesineAPIError, createClient, paginate } from "@andesine/sdk";
import { toContentSlug } from "@andesine/sdk/slug";
import {
  fromRoboxMarkdown,
  normalizeRoboxMarkdown,
  toRoboxMarkdown,
  type ContentNode
} from "@robox/resources-markdown";
import { LexoRank } from "lexorank";
import {
  GROUP_FIELDS,
  GROUPS,
  RESOURCE_FIELDS,
  RESOURCES,
  SEED_GROUPS,
  type FieldSpec,
  type SchemaField
} from "./seed-config";
import { entryMDX, parseFrontmatter } from "./seed-content";

type Client = ReturnType<typeof createClient>;

const { values: args } = parseArgs({
  options: {
    "site": { type: "string" },
    "site-url": { type: "string", default: "https://robox.com.au" },
    "webhook-url": { type: "string" },
    "no-publish": { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false }
  },
  allowPositionals: true
});
const summary = {
  created: 0,
  updated: 0,
  unchanged: 0,
  published: 0,
  warnings: [] as string[],
  failures: [] as string[]
};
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
) => {
  try {
    return await client.collections.get({ collectionSlugPath: slugPath });
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  log(`+ collection ${slugPath}`);
  summary.created += 1;

  if (args["dry-run"]) return { id: `dry_${slugPath}`, name, slugPath, path: slugPath };

  return client.collections.create({ name, ...(parentID ? { parentID } : {}) });
};
const enablePublishing = async (client: Client, collectionID: string) => {
  if (args["dry-run"]) return;

  await client.publishing.setCollection({ collectionID, enabled: true, publish: false });
};
/** Ensure the collection's local schema has exactly these fields, keeping field IDs by label. */
const ensureSchema = async (client: Client, collectionID: string, specs: FieldSpec[]) => {
  if (args["dry-run"]) return;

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
  )
    return;

  log(`~ schema on ${collectionID}`);

  const result = await client.schemas.apply({
    schemaID: local.id,
    confirmedDataLoss: true,
    name: "Resources seed",
    definition: { formatVersion: 1, fields }
  });

  if (result.migrationID)
    log(`  migration ${result.migrationID} for ${result.totalEntries} entries`);
};
const listEntries = async (client: Client, collectionID: string) => {
  const entries = [];

  for await (const entry of paginate((cursor) =>
    client.entries.list({ collectionID, limit: 100, ...(cursor ? { cursor } : {}) })
  )) {
    entries.push(entry);
  }

  return entries;
};
/** Create or update an entry by name; returns its ID. */
const upsertEntry = async (
  client: Client,
  collectionID: string,
  existing: Map<string, { id: string }>,
  name: string,
  mdx: string
): Promise<string | null> => {
  const found = existing.get(name);

  if (args["dry-run"]) {
    log(`${found ? "~" : "+"} entry ${name}`);
    return found?.id ?? null;
  }
  if (!found) {
    const entry = await client.entries.create({ collectionID, mdx });

    log(`+ entry ${name}`);
    summary.created += 1;

    return entry.id;
  }

  const current = await client.entries.get({ id: found.id, contentFormat: "mdx" });

  if (current.mdx?.trim() === mdx.trim()) {
    summary.unchanged += 1;
    return found.id;
  }

  await client.entries.update({
    id: found.id,
    mdx,
    expectedHash: current.hash,
    version: { name: "Resources seed" }
  });
  log(`~ entry ${name}`);
  summary.updated += 1;

  return found.id;
};
/** Put entries in this order, with fresh ranks after the current maximum, only if needed. */
const ensureOrder = async (client: Client, collectionID: string, ids: string[]) => {
  if (args["dry-run"] || ids.length < 2) return;

  const entries = await listEntries(client, collectionID);
  const rank = new Map(entries.map((entry) => [entry.id, entry.order]));
  const current = [...ids].sort((a, b) => (rank.get(a)! < rank.get(b)! ? -1 : 1));

  if (current.every((id, index) => id === ids[index])) return;

  let next = LexoRank.parse(
    entries
      .map((entry) => entry.order)
      .sort()
      .at(-1)!
  );

  for (const id of ids) {
    next = next.genNext();
    await client.entries.move({ id, order: next.toString() });
  }
  log(`~ reordered ${ids.length} entries`);
};
const publish = async (client: Client, entryIDs: string[]) => {
  if (args["dry-run"] || args["no-publish"] || !entryIDs.length) return;

  for (let index = 0; index < entryIDs.length; index += 100) {
    await client.publishing.bulkPublishEntries({
      channel: "published",
      entries: entryIDs.slice(index, index + 100).map((entryID) => ({ entryID }))
    });
  }
  summary.published += entryIDs.length;
};

/** Compare by structure-preserving normalisation; formatting-only changes (table padding) pass. */
const checkRoundTrip = async (client: Client, entryID: string, label: string, source: string) => {
  if (args["dry-run"]) return;

  const entry = await client.entries.get({ id: entryID });
  const body = (entry.fragments as Record<string, { content: ContentNode }>).body?.content;

  if (!body) {
    summary.failures.push(`${label}: no Body after import`);
    return;
  }

  const expected = await normalizeRoboxMarkdown(source);
  // Imported image URLs become assets, so compare images by alt text only.
  const strip = (markdown: string) => markdown.replace(/!\[([^\]]*)\]\([^)]*\)/g, "![$1]()");
  const actual = await toRoboxMarkdown(body, { imageURL: () => "" });

  if (strip(actual) !== strip(expected)) {
    summary.failures.push(`${label}: body does not round-trip`);
    console.error(
      `✗ ${label} round-trip differs:\n--- expected\n${expected}\n--- actual\n${actual}`
    );
  }
};

const importArticles = async (
  client: Client,
  groups: Map<string, { id: string }>,
  articlesDirectory: string,
  siteURL: string
) => {
  for (const group of SEED_GROUPS) {
    const collection = groups.get(group.slug)!;
    const directory = join(articlesDirectory, group.slug);
    const files = (await readdir(directory).catch(() => [])).filter((file) => file.endsWith(".md"));

    if (!files.length) {
      warn(`No articles in ${directory}`);
      continue;
    }

    const articles = await Promise.all(
      files.map(async (file) => {
        const { data, body } = parseFrontmatter(await readFile(join(directory, file), "utf8"));

        return { slug: basename(file, ".md"), data, body };
      })
    );

    articles.sort((a, b) => Number(a.data.order ?? 0) - Number(b.data.order ?? 0));

    const existing =
      args["dry-run"] && collection.id.startsWith("dry_")
        ? new Map()
        : new Map((await listEntries(client, collection.id)).map((entry) => [entry.name, entry]));
    const ids: string[] = [];

    for (const article of articles) {
      const label = `${group.slug}/${article.slug}`;
      const title = String(article.data.title ?? article.slug);
      const description = String(article.data.description ?? "");

      if (toContentSlug(title) !== article.slug)
        warn(
          `${label}: title "${title}" gives slug "${toContentSlug(title)}", not "${article.slug}"`
        );
      if (!description) warn(`${label}: no description`);
      if (description.length > 160)
        warn(`${label}: description is ${description.length} characters`);

      try {
        // Relative image paths resolve against the live site so the server can import them.
        const body = await fromRoboxMarkdown(article.body, {
          imageAssetID: (image) => new URL(image.url, siteURL).toString()
        });
        const mdx = await entryMDX(title, { Kind: "article", Description: description }, body);
        const id = await upsertEntry(client, collection.id, existing, title, mdx);

        if (id) {
          ids.push(id);
          await checkRoundTrip(client, id, label, article.body);
        }
      } catch (error) {
        summary.failures.push(
          `${label}: ${error instanceof Error ? error.message : String(error)}`
        );
        console.error(`✗ ${label}`, error);
      }
    }

    await ensureOrder(client, collection.id, ids);
    await publish(client, ids);
  }
};
const ensureWebhook = async (client: Client, url: string, roots: string[]) => {
  if (args["dry-run"]) return;

  for await (const endpoint of paginate((cursor) =>
    client.webhooks.list({ ...(cursor ? { cursor } : {}) })
  )) {
    if ((endpoint as { url: string }).url === url) return log(`= webhook ${url}`);
  }

  const { secret } = await client.webhooks.create({
    name: "Resources rebuild",
    url,
    eventTypes: ["publishing.channel_advanced", "entry.deleted", "collection.deleted"],
    schemaVersion: 1,
    collections: { mode: "selected", roots },
    channels: { mode: "selected", codes: ["published"] },
    restrictedContent: false
  });

  log(`+ webhook ${url}\n  Set ANDESINE_WEBHOOK_SECRET on the adapter (shown once): ${secret}`);
};

const main = async () => {
  const apiKey = process.env.ANDESINE_ADMIN_KEY;

  if (!apiKey) throw new Error("Set ANDESINE_ADMIN_KEY");

  const client = createClient({ baseURL: process.env.ANDESINE_API_URL, apiKey, retries: 2 });
  const resources = await ensureCollection(client, RESOURCES.name, RESOURCES.slugPath);
  const settingsRoot = await ensureCollection(client, GROUPS.name, GROUPS.slugPath);

  await enablePublishing(client, resources.id);
  await enablePublishing(client, settingsRoot.id);
  await ensureSchema(client, resources.id, RESOURCE_FIELDS);
  await ensureSchema(client, settingsRoot.id, GROUP_FIELDS);

  const groups = new Map<string, { id: string }>();
  const settingsEntries =
    args["dry-run"] && settingsRoot.id.startsWith("dry_")
      ? new Map()
      : new Map((await listEntries(client, settingsRoot.id)).map((entry) => [entry.name, entry]));
  const settingsIDs: string[] = [];

  // Created in display order; a new collection goes last.
  for (const group of SEED_GROUPS) {
    groups.set(
      group.slug,
      await ensureCollection(
        client,
        group.title,
        `${RESOURCES.slugPath}/${group.slug}`,
        resources.id
      )
    );

    const id = await upsertEntry(
      client,
      settingsRoot.id,
      settingsEntries,
      group.slug,
      await entryMDX(group.slug, {
        Title: group.title,
        Tag: group.tag,
        Blurb: group.blurb,
        Accent: group.accent
      })
    );

    if (id) settingsIDs.push(id);
  }

  await publish(client, settingsIDs);

  if (args.site) {
    await importArticles(
      client,
      groups,
      resolve(args.site, "src/features/docs/articles"),
      args["site-url"]!
    );
  } else {
    warn("No --site given; skipped article import");
  }
  if (args["webhook-url"])
    await ensureWebhook(client, args["webhook-url"], [resources.id, settingsRoot.id]);

  log(
    `\nDone${args["dry-run"] ? " (dry run)" : ""}: ${summary.created} created, ${summary.updated} updated, ` +
      `${summary.unchanged} unchanged, ${summary.published} published, ${summary.warnings.length} warnings, ` +
      `${summary.failures.length} failures.`
  );
  summary.failures.forEach((failure) => console.error(`✗ ${failure}`));

  if (summary.failures.length) process.exitCode = 1;
};

await main();
