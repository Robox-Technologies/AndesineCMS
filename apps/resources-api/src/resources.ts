import { toRoboxMarkdown, type ContentNode } from "@robox/resources-markdown";
import { buildLinks } from "./links";
import type { RawEntry, RawGroupCollection, RawResources, ResourceSource } from "./source";
import type { Accent, ContentFile, ContentItem, Group, Issue, ShortLink, Status } from "./types";

/** Generated separately from roboxlib; the website merges it in after the CMS groups. */
const RESERVED_GROUP_SLUGS = new Set(["python-reference"]);
const ACCENTS: readonly Accent[] = ["red", "yellow", "green", "blue"];
const MAX_DESCRIPTION_LENGTH = 160;
/** Links written as `asset:<assetID>` point at a file uploaded to the entry. */
const ASSET_LINK = /^asset:(ast_[A-Za-z\d]+)$/;
/** A `file` property holds the asset ID; `asset:<assetID>` is accepted too. */
const FILE_VALUE = /^(?:asset:)?(ast_[A-Za-z\d]+)$/;
// Schema field keys: Andesine camel-cases the labels (Description → description).
const FIELDS = {
  kind: "kind",
  description: "description",
  file: "file",
  body: "body",
  title: "title",
  tag: "tag",
  blurb: "blurb",
  accent: "accent"
} as const;

interface BuildOptions {
  /** Draft reads include unpublished content and use the source's own asset URLs. */
  status: Status;
  /** This service's public origin, for stable asset URLs. */
  publicURL: string;
  source: ResourceSource;
  /** Site path of the resources section; defaults to `/resources`. */
  resourcesPath?: string;
  /** Short link slug owners from the link state (slug → entry ID). */
  linkOwners?: Record<string, string>;
}
interface BuiltResources {
  groups: Group[];
  content: ContentItem[];
  links: ShortLink[];
  issues: Issue[];
  /** Short link slug owners once this build is live; the webhook records them. */
  linkOwners: Record<string, string>;
}

const text = (entry: RawEntry | undefined, key: string): string => {
  const value = entry?.properties[key]?.value;

  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return String(value[0] ?? "").trim();

  return value === undefined || value === null ? "" : String(value).trim();
};
const stableAssetURL = (publicURL: string, entryID: string, assetID: string, variant: string) => {
  return `${publicURL.replace(/\/$/, "")}/v1/assets/${entryID}/${assetID}/${variant}`;
};
const walk = (node: ContentNode, visit: (node: ContentNode) => void): void => {
  visit(node);
  node.content?.forEach((child) => walk(child, visit));
};
const fileFromURL = (url: string): ContentFile => {
  const path = (() => {
    try {
      return new URL(url).pathname;
    } catch {
      return url;
    }
  })();
  const name = decodeURIComponent(path.split("/").filter(Boolean).pop() ?? "download");
  const extension = /\.([A-Za-z\d]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";

  return { url, byteSize: null, type: extension, name };
};

const buildGroup = (
  collection: RawGroupCollection,
  index: number,
  settings: RawEntry | undefined,
  options: BuildOptions,
  issues: Issue[]
): Group | null => {
  const target = `group/${collection.slug}`;

  if (RESERVED_GROUP_SLUGS.has(collection.slug)) {
    issues.push({
      severity: "error",
      target,
      message: `"${collection.slug}" is reserved for the generated Library Reference; rename this group.`
    });
    return null;
  }
  if (!settings) {
    issues.push({
      severity: "error",
      target,
      message:
        options.status === "published"
          ? `No published group settings. Publish an entry named "${collection.slug}" in Resource Groups.`
          : `No group settings. Create an entry named "${collection.slug}" in Resource Groups.`
    });

    if (options.status === "published") return null;
  }

  const title = text(settings, FIELDS.title) || collection.name;
  const tag = text(settings, FIELDS.tag);
  const blurb = text(settings, FIELDS.blurb);
  const accent = text(settings, FIELDS.accent) as Accent;

  if (settings && !tag) issues.push({ severity: "error", target, message: "Tag is empty." });
  if (tag.split(/\s+/).length > 2)
    issues.push({ severity: "warning", target, message: `Tag "${tag}" is longer than 2 words.` });
  if (settings && !blurb) issues.push({ severity: "error", target, message: "Blurb is empty." });
  if (settings && !ACCENTS.includes(accent))
    issues.push({
      severity: "error",
      target,
      message: `Accent must be one of ${ACCENTS.join(", ")}; using blue.`
    });

  return {
    slug: collection.slug,
    title,
    tag,
    blurb,
    accent: ACCENTS.includes(accent) ? accent : "blue",
    order: index + 1,
    status: settings?.published ? "published" : "draft"
  };
};
const buildItem = async (
  group: Group,
  entry: RawEntry,
  index: number,
  options: BuildOptions,
  issues: Issue[]
): Promise<ContentItem | null> => {
  const target = `content/${group.slug}/${entry.slug}`;
  const kindValue = text(entry, FIELDS.kind) || "article";
  const kind = kindValue === "file" ? "file" : "article";
  const description = text(entry, FIELDS.description);

  if (kindValue !== "article" && kindValue !== "file")
    issues.push({
      severity: "warning",
      target,
      message: `Unknown kind "${kindValue}"; treated as article.`
    });
  if (!description) issues.push({ severity: "error", target, message: "Description is empty." });
  if (description.length > MAX_DESCRIPTION_LENGTH)
    issues.push({
      severity: "error",
      target,
      message: `Description is ${description.length} characters; the limit is ${MAX_DESCRIPTION_LENGTH}.`
    });

  const item: ContentItem = {
    kind,
    group: group.slug,
    slug: entry.slug,
    title: entry.name,
    description,
    order: index + 1,
    status: entry.published ? "published" : "draft",
    updatedAt: entry.updatedAt
  };
  const assetURL = async (assetID: string, variant: string): Promise<string> => {
    if (options.status === "published")
      return stableAssetURL(options.publicURL, entry.id, assetID, variant);

    return (await options.source.asset(entry, assetID, variant))?.url ?? "";
  };
  // An uploaded file: its size, type and name from the asset, its URL stable when published.
  const uploadedFile = async (assetID: string): Promise<ContentFile | null> => {
    const asset = await options.source.asset(entry, assetID, "source");

    if (!asset) return null;

    return {
      url: await assetURL(assetID, "source"),
      byteSize: asset.byteSize,
      type: asset.format,
      name: asset.filename || `${entry.slug}.${asset.format}`
    };
  };

  if (kind === "file") {
    const value = entry.properties[FIELDS.file]?.value;
    const assetID = typeof value === "string" ? FILE_VALUE.exec(value)?.[1] : undefined;
    // Older items hold a URL to a file hosted elsewhere.
    const file = assetID
      ? await uploadedFile(assetID)
      : typeof value === "string" && value
        ? fileFromURL(value)
        : value && typeof value === "object" && "url" in value
          ? (value as ContentFile)
          : null;

    if (!file) {
      issues.push({
        severity: "error",
        target,
        message: assetID ? "File item's upload is not available." : "File item has no file."
      });
      return null;
    }

    return { ...item, file };
  }

  const body = entry.fragments[FIELDS.body]?.content;

  if (!body) {
    issues.push({ severity: "error", target, message: "Article has no Body." });
    return null;
  }

  walk(body, (node) => {
    if (node.type !== "image") return;
    if (!node.attrs?.assetID)
      issues.push({ severity: "warning", target, message: "An image has no uploaded file." });
    if (!String(node.attrs?.alt ?? "").trim())
      issues.push({ severity: "warning", target, message: "An image has no alt text." });
  });

  try {
    item.body = await toRoboxMarkdown(body, {
      imageURL: (node) => {
        const assetID = node.attrs?.assetID;

        return typeof assetID === "string" && assetID ? assetURL(assetID, "display") : "";
      },
      resolveLink: async (href) => {
        const match = ASSET_LINK.exec(href);

        return match ? assetURL(match[1]!, "source") : href;
      }
    });
  } catch (error) {
    issues.push({
      severity: "error",
      target,
      message: `Body can't be exported: ${error instanceof Error ? error.message : String(error)}`
    });
    return null;
  }

  return item;
};

/** Map raw Andesine content to the spec's groups and content, collecting validation issues. */
const buildResources = async (
  raw: RawResources,
  options: BuildOptions
): Promise<BuiltResources> => {
  const issues: Issue[] = [];
  const groups: Group[] = [];
  const content: ContentItem[] = [];
  const settingsBySlug = new Map(raw.settings.map((entry) => [entry.slug, entry]));
  const collectionSlugs = new Set(raw.groups.map(({ slug }) => slug));

  for (const [index, collection] of raw.groups.entries()) {
    const group = buildGroup(
      collection,
      index,
      settingsBySlug.get(collection.slug),
      options,
      issues
    );

    if (!group) continue;

    groups.push(group);

    const items = await Promise.all(
      collection.entries.map((entry, entryIndex) =>
        buildItem(group, entry, entryIndex, options, issues)
      )
    );

    content.push(...items.filter((item): item is ContentItem => item !== null));
  }

  for (const entry of raw.settings) {
    if (!collectionSlugs.has(entry.slug))
      issues.push({
        severity: "warning",
        target: `group/${entry.slug}`,
        message: `Group settings "${entry.name}" match no collection in Resources.`
      });
  }
  for (const entry of raw.stray) {
    issues.push({
      severity: "warning",
      target: `content/${entry.slug}`,
      message: `"${entry.name}" is directly in Resources; move it into a group.`
    });
  }

  // Renumber after skipped groups so order stays 1, 2, 3…
  groups.forEach((group, index) => (group.order = index + 1));

  const links = await buildLinks(raw.links, content, {
    status: options.status,
    resourcesPath: options.resourcesPath ?? "/resources",
    owners: options.linkOwners ?? {},
    fileURL: async (entry, assetID) => {
      const asset = await options.source.asset(entry, assetID, "source");

      if (!asset) return null;
      if (options.status === "published")
        return stableAssetURL(options.publicURL, entry.id, assetID, "source");

      return asset.url;
    }
  });

  return {
    groups,
    content,
    links: links.links,
    issues: [...issues, ...links.issues],
    linkOwners: links.owners
  };
};

export { ASSET_LINK, MAX_DESCRIPTION_LENGTH, RESERVED_GROUP_SLUGS, buildResources, stableAssetURL };
export type { BuildOptions, BuiltResources };
