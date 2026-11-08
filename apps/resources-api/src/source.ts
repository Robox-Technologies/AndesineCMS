import { AndesineAPIError, createClient, paginate, paginatePages } from "@andesine/sdk";
import type { ContentNode } from "@robox/resources-markdown";

/** A property value as Andesine returns it. */
interface RawProperty {
  name: string;
  type: string;
  value: unknown;
}
interface RawAsset {
  assetID: string;
  variant: string;
  format: string;
  byteSize: number;
  /** The uploaded file's name; missing from older content API versions. */
  filename?: string;
  url: string;
}
interface RawEntry {
  id: string;
  /** Entry name: the content title, or the group slug for settings entries. */
  name: string;
  /** Last segment of the entry's slug path. */
  slug: string;
  published: boolean;
  updatedAt: string;
  properties: Record<string, RawProperty>;
  fragments: Record<string, { name: string; content: ContentNode }>;
  /** Published assets; empty for drafts (resolve with `asset`). */
  assets: RawAsset[];
}
interface RawGroupCollection {
  id: string;
  name: string;
  slug: string;
  /** Entries in display order. */
  entries: RawEntry[];
}
interface RawResources {
  /** Group collections in display order. */
  groups: RawGroupCollection[];
  /** Entries in the group settings collection, keyed by nothing; their slug is the group slug. */
  settings: RawEntry[];
  /** Entries placed directly in the resources root, outside any group. */
  stray: RawEntry[];
  /** Entries in the short links collection, in display order. */
  links: RawEntry[];
  /** Changes whenever the content changes; used for the ETag. */
  version: string;
}
interface SourceConfig {
  apiURL: string;
  resourcesPath: string;
  groupsPath: string;
  linksPath: string;
}
interface ResourceSource {
  load(): Promise<RawResources>;
  /** An image or file asset of this source's content, with a URL it can be fetched from. */
  asset(entry: RawEntry, assetID: string, variant: string): Promise<RawAsset | null>;
}

type Client = ReturnType<typeof createClient>;

const lastSegment = (slugPath: string): string => slugPath.split("/").filter(Boolean).pop() ?? "";
const isNotFound = (error: unknown): boolean => {
  return error instanceof AndesineAPIError && (error.status === 404 || error.code === "NOT_FOUND");
};
const EMPTY: RawResources = { groups: [], settings: [], stray: [], links: [], version: "empty" };
/** A collection that doesn't exist yet reads as empty. */
const orEmpty = <T>(promise: Promise<T[]>): Promise<T[]> =>
  promise.catch((error: unknown) => {
    if (isNotFound(error)) return [];
    throw error;
  });

/** Published content: one `published` channel snapshot, read with a `read:publishing` key. */
const createPublishedSource = (config: SourceConfig, apiKey: string): ResourceSource => {
  const client = createClient({ baseURL: config.apiURL, apiKey, retries: 2 });
  const listAll = async (content: ReturnType<Client["atSnapshot"]>, collectionSlugPath: string) => {
    const entries = [];

    for await (const page of paginatePages((cursor) =>
      content.listEntries({
        collectionSlugPath,
        descendants: true,
        includeContent: true,
        limit: 100,
        ...(cursor ? { cursor } : {})
      })
    )) {
      entries.push(...page.data);
    }

    return entries as Array<{
      id: string;
      slugPath: string;
      name: string;
      version: { createdAt: string };
      assets: RawAsset[];
      properties: RawEntry["properties"];
      fragments: RawEntry["fragments"];
    }>;
  };

  return {
    async load() {
      let tree;

      try {
        tree = await client.content.getTree({
          collectionSlugPath: config.resourcesPath,
          channel: "published"
        });
      } catch (error) {
        if (isNotFound(error)) return EMPTY;
        throw error;
      }

      const content = client.atSnapshot(tree.snapshotID);
      const [entries, settings, links] = await Promise.all([
        listAll(content, config.resourcesPath),
        orEmpty(listAll(content, config.groupsPath)),
        orEmpty(listAll(content, config.linksPath))
      ]);
      const byID = new Map(entries.map((entry) => [entry.id, entry]));
      const toRaw = (entry: (typeof entries)[number]): RawEntry => ({
        id: entry.id,
        name: entry.name,
        slug: lastSegment(entry.slugPath),
        published: true,
        updatedAt: entry.version.createdAt,
        properties: entry.properties,
        fragments: entry.fragments,
        assets: entry.assets
      });
      const treeEntries = (list: Array<{ id: string }>) =>
        list.flatMap(({ id }) => {
          const entry = byID.get(id);

          return entry ? [toRaw(entry)] : [];
        });

      return {
        groups: tree.collection.collections.map((collection) => ({
          id: collection.id ?? "",
          name: collection.name,
          slug: lastSegment(collection.slugPath),
          entries: treeEntries(collection.entries)
        })),
        settings: settings.map(toRaw),
        stray: treeEntries(tree.collection.entries),
        links: links.map(toRaw),
        version: tree.snapshotID
      };
    },
    async asset(entry, assetID, variant) {
      return (
        entry.assets.find((asset) => asset.assetID === assetID && asset.variant === variant) ?? null
      );
    }
  };
};

/**
 * Draft content: the working copy of every entry, read with a `read:entries` + `read:collections`
 * key. `published` comes from the published source, when one is given.
 */
const createDraftSource = (
  config: SourceConfig,
  apiKey: string,
  published?: ResourceSource
): ResourceSource => {
  const client = createClient({ baseURL: config.apiURL, apiKey, retries: 2 });
  const listEntries = async (collectionID: string): Promise<RawEntry[]> => {
    const summaries = [];

    for await (const entry of paginate((cursor) =>
      client.entries.list({ collectionID, limit: 100, ...(cursor ? { cursor } : {}) })
    )) {
      summaries.push(entry);
    }

    // LexoRank strings sort lexicographically.
    summaries.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

    return Promise.all(
      summaries.map(async (summary) => {
        const entry = await client.entries.get({ id: summary.id });

        return {
          id: entry.id,
          name: entry.name,
          slug: lastSegment(entry.slugPath),
          published: false,
          updatedAt: entry.updatedAt,
          properties: entry.properties as RawEntry["properties"],
          fragments: entry.fragments as RawEntry["fragments"],
          assets: []
        };
      })
    );
  };
  const getCollection = async (collectionSlugPath: string) => {
    try {
      return await client.collections.get({ collectionSlugPath });
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  };

  return {
    async load() {
      const [root, settingsRoot, linksRoot, live] = await Promise.all([
        getCollection(config.resourcesPath),
        getCollection(config.groupsPath),
        getCollection(config.linksPath),
        published?.load().catch(() => EMPTY) ?? EMPTY
      ]);

      if (!root) return EMPTY;

      const publishedIDs = new Set(
        [...live.groups.flatMap((group) => group.entries), ...live.settings, ...live.links].map(
          ({ id }) => id
        )
      );
      const markPublished = (entries: RawEntry[]) =>
        entries.map((entry) => ({ ...entry, published: publishedIDs.has(entry.id) }));
      const children = [];

      for await (const collection of paginate((cursor) =>
        client.collections.list({
          collectionID: root.id,
          limit: 100,
          ...(cursor ? { cursor } : {})
        })
      )) {
        children.push(collection);
      }

      const [groups, settings, stray, links] = await Promise.all([
        Promise.all(
          children.map(async (collection) => ({
            id: collection.id,
            name: collection.name,
            slug: lastSegment(collection.slugPath),
            entries: markPublished(await listEntries(collection.id))
          }))
        ),
        settingsRoot ? listEntries(settingsRoot.id).then(markPublished) : [],
        listEntries(root.id).then(markPublished),
        linksRoot ? listEntries(linksRoot.id).then(markPublished) : []
      ]);

      return { groups, settings, stray, links, version: `draft-${Date.now()}` };
    },
    async asset(entry, assetID, variant) {
      try {
        const asset = await client.assets.get({ assetID, entryID: entry.id });
        const file =
          asset.files.find((candidate) => candidate.variant === variant) ?? asset.files[0];

        return file
          ? {
              assetID,
              variant: file.variant,
              format: file.format,
              byteSize: file.byteSize,
              filename: asset.filename,
              url: file.url
            }
          : null;
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    }
  };
};

export { createDraftSource, createPublishedSource, isNotFound, lastSegment };
export type {
  RawAsset,
  RawEntry,
  RawGroupCollection,
  RawProperty,
  RawResources,
  ResourceSource,
  SourceConfig
};
