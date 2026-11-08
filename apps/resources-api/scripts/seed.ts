/**
 * Re-runnable seed for the Resources CMS.
 *
 *   pnpm --filter @robox/resources-api seed -- --site ../website [--site-url https://robox.com.au]
 *     [--payload-url https://old-cms.example] [--webhook-url https://resources.example.com/v1/hooks/andesine]
 *     [--no-publish] [--dry-run]
 *
 * Env: ANDESINE_API_URL, ANDESINE_ADMIN_KEY (collections, entries, publishing, webhooks, roles,
 * read:*).
 *
 * 1. Ensures `Resources`, `Resource Groups` and `Short Links`, publishing on each, and their schemas.
 * 2. Ensures the Editor (no publishing) and Publisher roles.
 * 3. Ensures the three groups (collection + settings entry), in order.
 * 4. Imports `src/features/docs/articles/<group>/<slug>.md` from the website repo, in frontmatter
 *    order, and checks each body round-trips unchanged through the Ro/Box Markdown exporter.
 * 5. With --payload-url, imports the old CMS's Teacher and Student Resources as drafts: articles
 *    from Lexical, downloads re-uploaded as file assets. Its `redirects` (printed short links) are
 *    imported with their slugs unchanged, files re-uploaded, and **published**; the run fails if
 *    any can't be.
 * 6. Optionally creates the rebuild webhook (or widens an existing one to all three collections).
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
  LINK_FIELDS,
  LINKS,
  RESOURCE_FIELDS,
  RESOURCES,
  SEED_GROUPS,
  SEED_ROLES,
  type FieldSpec,
  type SchemaField
} from "./seed-config";
import { loadPayloadItems, loadPayloadRedirects, type ImportItem } from "./payload";
import { LINK_SLUG } from "../src/links";
import { entryMDX, parseFrontmatter } from "./seed-content";

type Client = ReturnType<typeof createClient>;

const { values: args } = parseArgs({
  options: {
    "site": { type: "string" },
    "site-url": { type: "string", default: "https://robox.com.au" },
    "webhook-url": { type: "string" },
    "payload-url": { type: "string" },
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

/**
 * Entry names can't contain `/`, so "Ro/Box" is written with a division slash (U+2215), which
 * looks the same. The slug drops it either way: "Ro/Box" and "Ro∕Box" both give `ro-box`.
 */
const toEntryName = (title: string, label?: string): string => {
  if (!title.includes("/")) return title;
  if (label) warn(`${label}: "/" in the title is written as "∕" (entry names can't contain "/")`);

  return title.replaceAll("/", "\u2215");
};
/** §7: Editor edits and saves without publishing; Publisher can also publish. */
const ensureRoles = async (client: Client) => {
  if (args["dry-run"]) return;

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
    } else if (
      role.permissions.length !== permissions.length ||
      !permissions.every((permission) => role.permissions.includes(permission))
    ) {
      await client.roles.update({ id: role.id, permissions });
      log(`~ role ${spec.name}: ${permissions.join(", ")}`);
    }
  }
};
const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** A new asset ID: a random UUID in Andesine's base62 form, `ast_…`. */
const newAssetID = (): string => {
  const hex = crypto.randomUUID().replaceAll("-", "");
  const zeros = /^(?:00)*/.exec(hex)![0].length / 2;
  let value = BigInt(`0x${hex}`);
  let digits = "";

  while (value > 0n) {
    digits = BASE62[Number(value % 62n)] + digits;
    value /= 62n;
  }

  return `ast_${"0".repeat(zeros)}${digits}`;
};
/** Downloads a file and uploads it to the entry as a file asset; returns the asset ID. */
const uploadFileAsset = async (client: Client, entryID: string, url: string): Promise<string> => {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);

  const bytes = new Uint8Array(await response.arrayBuffer());
  const filename = decodeURIComponent(new URL(url).pathname.split("/").pop() || "download");

  if (!/\.(pdf|pptx|docx)$/i.test(filename))
    throw new Error(`"${filename}" is not a PDF, PPTX or DOCX`);

  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const checksum = Buffer.from(digest).toString("hex");
  const assetID = newAssetID();

  await client.assets.register({ assetID, entryID, filename, byteSize: bytes.length, checksum });
  await client.assets.upload({ assetID, file: new File([bytes], filename) });

  for (let attempt = 0; attempt < 60; attempt++) {
    const asset = await client.assets.get({ assetID, entryID });

    if (asset.status === "ready") return assetID;
    if (asset.status === "failed")
      throw new Error(`"${filename}" was rejected: ${asset.failureReason ?? "unknown reason"}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`"${filename}" is still processing`);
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
      const title = toEntryName(String(article.data.title ?? article.slug), label);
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
    articles.forEach(({ data, slug }) =>
      repoTitles.add(`${group.slug}/${toEntryName(String(data.title ?? slug))}`)
    );
  }
};
/** `<group>/<entry name>` of every repo article, so the Payload import never overwrites one. */
const repoTitles = new Set<string>();

/**
 * Old Payload items, imported as drafts for review. Files are downloaded and re-uploaded once:
 * an entry whose File is already set keeps it.
 */
const importPayload = async (
  client: Client,
  groups: Map<string, { id: string }>,
  cmsURL: string
) => {
  const items = await loadPayloadItems(cmsURL);
  const existingByGroup = new Map<string, Map<string, { id: string }>>();

  log(`Old CMS: ${items.length} published Teacher and Student Resources items`);
  if (!args.site) warn("No --site: Payload items only create entries; existing ones are skipped");

  for (const item of items) {
    const label = `payload/${item.group}/${item.sourceID}`;
    const collection = groups.get(item.group)!;
    const name = toEntryName(item.title, label);

    if (!existingByGroup.has(item.group)) {
      existingByGroup.set(
        item.group,
        args["dry-run"] && collection.id.startsWith("dry_")
          ? new Map()
          : new Map((await listEntries(client, collection.id)).map((entry) => [entry.name, entry]))
      );
    }

    const existing = existingByGroup.get(item.group)!;

    item.warnings.forEach((message) => warn(`${label} "${name}": ${message}`));
    if (repoTitles.has(`${item.group}/${name}`) || (!args.site && existing.has(name))) {
      warn(`${label}: "${name}" already exists in ${item.group}; skipped (rename one of them)`);
      continue;
    }
    if (!item.description) warn(`${label} "${name}": no description`);
    if (item.description.length > 160)
      warn(`${label} "${name}": description is ${item.description.length} characters`);

    try {
      const id = await importPayloadItem(client, collection.id, existing, name, item);

      if (id) existing.set(name, { id });
    } catch (error) {
      summary.failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`✗ ${label}`, error);
    }
  }
};
const importPayloadItem = async (
  client: Client,
  collectionID: string,
  existing: Map<string, { id: string }>,
  name: string,
  item: ImportItem
): Promise<string | null> => {
  const properties = { Kind: item.kind, Description: item.description };

  if (item.kind === "article") {
    const body = await fromRoboxMarkdown(item.markdown ?? "", {
      imageAssetID: (image) => image.url
    });

    return upsertEntry(
      client,
      collectionID,
      existing,
      name,
      await entryMDX(name, properties, body)
    );
  }

  return upsertFileEntry(client, collectionID, existing, name, properties, item.fileURL);
};
/** The entry's current File (asset ID), or "". */
const currentFile = async (client: Client, entryID: string): Promise<string> => {
  const entry = await client.entries.get({ id: entryID });

  return String(
    (entry.properties as Record<string, { value: unknown }> | undefined)?.file?.value ?? ""
  );
};
/**
 * A file entry is written first, so the upload can be attached to it, then given its File. An
 * entry whose File is already set keeps it, so files are uploaded once.
 */
const upsertFileEntry = async (
  client: Client,
  collectionID: string,
  existing: Map<string, { id: string }>,
  name: string,
  properties: Record<string, string>,
  fileURL: string | null | undefined
): Promise<string | null> => {
  const found = existing.get(name);
  const file = found && !args["dry-run"] ? await currentFile(client, found.id) : "";
  const id =
    found?.id ??
    (await upsertEntry(client, collectionID, existing, name, await entryMDX(name, properties)));

  if (!id || args["dry-run"]) return id;

  const assetID = file || (fileURL ? await uploadFileAsset(client, id, fileURL) : "");

  if (!assetID) warn(`"${name}": no file to upload`);

  return upsertEntry(
    client,
    collectionID,
    new Map([[name, { id }]]),
    name,
    await entryMDX(name, { ...properties, ...(assetID ? { File: assetID } : {}) })
  );
};
/**
 * The old CMS's redirects: printed URLs, so every slug is kept exactly and published, and any that
 * can't be imported fails the run. An entry (named by its slug) that already has a file is left as
 * an editor may have changed it since.
 */
const importPayloadRedirects = async (client: Client, collectionID: string, cmsURL: string) => {
  const links = await loadPayloadRedirects(cmsURL);
  const existing =
    args["dry-run"] && collectionID.startsWith("dry_")
      ? new Map<string, { id: string }>()
      : new Map((await listEntries(client, collectionID)).map((entry) => [entry.name, entry]));
  const toPublish: string[] = [];
  const imported: string[] = [];

  log(`Old CMS: ${links.length} redirects`);

  for (const link of links) {
    const label = `payload/redirect/${link.slug || link.sourceID}`;
    const found = existing.get(link.slug);

    if (!LINK_SLUG.test(link.slug)) {
      summary.failures.push(
        `${label}: slug "${link.slug}" is not lowercase letters, digits and "-"`
      );
      continue;
    }
    try {
      if (found && !args["dry-run"] && (await currentFile(client, found.id))) {
        log(`= link ${link.slug} (exists; left as it is)`);
        imported.push(link.slug);
        continue;
      }
      if (!link.fileURL) throw new Error("its destination file is gone");

      const id = await upsertFileEntry(
        client,
        collectionID,
        existing,
        link.slug,
        { Slug: link.slug, Destination: "file", Note: "Imported from the old CMS." },
        link.fileURL
      );

      if (id) {
        existing.set(link.slug, { id });
        toPublish.push(id);
      }
      imported.push(link.slug);
    } catch (error) {
      summary.failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`✗ ${label}`, error);
    }
  }

  if (args["no-publish"] && toPublish.length)
    warn(`--no-publish: ${toPublish.length} imported short links are NOT live; publish them`);
  await publish(client, toPublish);
  log(`Short links (${imported.length}/${links.length}): ${imported.join(", ") || "none"}`);
};
const ensureWebhook = async (client: Client, url: string, roots: string[]) => {
  if (args["dry-run"]) return;

  for await (const endpoint of paginate((cursor) =>
    client.webhooks.list({ ...(cursor ? { cursor } : {}) })
  )) {
    if (endpoint.url !== url) continue;

    const current = endpoint.collections.mode === "selected" ? endpoint.collections.roots : null;

    if (!current || roots.every((root) => current.includes(root))) return log(`= webhook ${url}`);

    await client.webhooks.update({
      id: endpoint.id,
      expectedRevision: endpoint.revision,
      collections: { mode: "selected", roots: [...new Set([...current, ...roots])] }
    });
    return log(`~ webhook ${url}: now covers ${roots.length} collections`);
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
  const linksRoot = await ensureCollection(client, LINKS.name, LINKS.slugPath);

  await enablePublishing(client, resources.id);
  await enablePublishing(client, settingsRoot.id);
  await enablePublishing(client, linksRoot.id);
  await ensureSchema(client, resources.id, RESOURCE_FIELDS);
  await ensureSchema(client, settingsRoot.id, GROUP_FIELDS);
  await ensureSchema(client, linksRoot.id, LINK_FIELDS);
  await ensureRoles(client);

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
  if (args["payload-url"]) {
    await importPayload(client, groups, args["payload-url"]);
    await importPayloadRedirects(client, linksRoot.id, args["payload-url"]);
  }
  if (args["webhook-url"])
    await ensureWebhook(client, args["webhook-url"], [resources.id, settingsRoot.id, linksRoot.id]);

  log(
    `\nDone${args["dry-run"] ? " (dry run)" : ""}: ${summary.created} created, ${summary.updated} updated, ` +
      `${summary.unchanged} unchanged, ${summary.published} published, ${summary.warnings.length} warnings, ` +
      `${summary.failures.length} failures.`
  );
  summary.failures.forEach((failure) => console.error(`✗ ${failure}`));

  if (summary.failures.length) process.exitCode = 1;
};

await main();
