import type { RawEntry } from "./source";
import type { ContentItem, Issue, ShortLink, Status } from "./types";

/**
 * Short links: printed `/api/redirect/<slug>` URLs on packaging, manuals and stickers. They can't be
 * reprinted, so a published slug is kept forever: editing it later is refused, and one that stops
 * being served is reported.
 */

/** Same rule as the old Payload `redirects` collection and the website's route. */
const LINK_SLUG = /^[a-z0-9-]+$/;
const DESTINATIONS = ["file", "resource", "url"] as const;
/** A `file` property holds the asset ID; `asset:<assetID>` is accepted too. */
const FILE_VALUE = /^(?:asset:)?(ast_[A-Za-z\d]+)$/;
// Schema field keys: Andesine camel-cases the labels (Destination → destination).
const LINK_FIELDS = {
  slug: "slug",
  destination: "destination",
  file: "file",
  resource: "resource",
  url: "url"
} as const;

interface LinkState {
  /** Every slug ever published → the entry that serves it now (or last did). */
  owners: Record<string, string>;
  /** Bumped on every change, for the ETag. */
  version: number;
}
interface LinkOptions {
  status: Status;
  /** `/resources`: resource destinations become `<resourcesPath>/<group>/<slug>`. */
  resourcesPath: string;
  /** Slug owners from the link state. */
  owners: Record<string, string>;
  /** The file's URL for a link's uploaded file, or null when it isn't available. */
  fileURL(entry: RawEntry, assetID: string): Promise<string | null>;
}
interface BuiltLinks {
  links: ShortLink[];
  issues: Issue[];
  /** The link state's owners after this build is served. */
  owners: Record<string, string>;
}

const LINK_STATE_KEY = "link-state";

const text = (entry: RawEntry, key: string): string => {
  const value = entry.properties[key]?.value;

  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return String(value[0] ?? "").trim();

  return value === undefined || value === null ? "" : String(value).trim();
};
const sitePath = (path: string): string => `/${path.split("/").filter(Boolean).join("/")}`;
/** `group/slug`, `/resources/group/slug` or a full robox.com.au URL → `[group, slug]`. */
const parseResource = (value: string, resourcesPath: string): [string, string] | null => {
  let path = value;

  try {
    path = new URL(value).pathname;
  } catch {
    // Not a URL: a path.
  }

  const base = sitePath(resourcesPath);
  let normalized = sitePath(path);

  if (normalized.startsWith(`${base}/`)) normalized = normalized.slice(base.length);

  const segments = normalized.split("/").filter(Boolean);

  return segments.length === 2 ? [segments[0]!, segments[1]!] : null;
};
const resolveURL = (value: string): string | null => {
  // A site path such as `/hub`.
  if (value.startsWith("/") && !value.startsWith("//")) return value;

  try {
    const url = new URL(value);

    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};

/** Map raw link entries to short links, collecting validation issues. */
const buildLinks = async (
  entries: RawEntry[],
  content: ContentItem[],
  options: LinkOptions
): Promise<BuiltLinks> => {
  const issues: Issue[] = [];
  const slugOf = new Map(Object.entries(options.owners).map(([slug, id]) => [id, slug]));
  const candidates: Array<{ entry: RawEntry; slug: string; to: string }> = [];

  const resolve = async (entry: RawEntry, target: string): Promise<string | null> => {
    const fail = (message: string) => {
      issues.push({ severity: "error", target, message });
      return null;
    };
    const destination = text(entry, LINK_FIELDS.destination);

    switch (destination) {
      case "file": {
        const value = text(entry, LINK_FIELDS.file);
        const assetID = FILE_VALUE.exec(value)?.[1];

        if (!assetID) return fail("Destination is file, but no file is uploaded.");

        return (
          (await options.fileURL(entry, assetID)) ?? fail("The uploaded file is not available.")
        );
      }
      case "resource": {
        const value = text(entry, LINK_FIELDS.resource);

        if (!value) return fail("Destination is resource, but Resource is empty.");

        const parsed = parseResource(value, options.resourcesPath);

        if (!parsed)
          return fail(`Resource "${value}" should be <group>/<slug>, e.g. instructions/assembly.`);

        const [group, slug] = parsed;
        const item = content.find(
          (candidate) => candidate.group === group && candidate.slug === slug
        );

        if (item && item.status !== "published")
          return fail(`Resource "${group}/${slug}" is not published.`);
        if (!item)
          return fail(
            options.status === "draft"
              ? `No item "${group}/${slug}" in the drafts. If it was renamed or moved, publishing ` +
                  `that breaks this link; point the link at its new slug.`
              : `Resource "${group}/${slug}" is not a published item.`
          );

        return `${sitePath(options.resourcesPath)}/${group}/${slug}`;
      }
      case "url": {
        const value = text(entry, LINK_FIELDS.url);

        if (!value) return fail("Destination is url, but URL is empty.");

        return resolveURL(value) ?? fail(`URL "${value}" must start with https:// or /.`);
      }
      default:
        return fail(`Destination must be one of ${DESTINATIONS.join(", ")}.`);
    }
  };

  for (const entry of entries) {
    const label = text(entry, LINK_FIELDS.slug);
    const original = slugOf.get(entry.id);
    let slug = label;

    if (!label && !original) {
      issues.push({ severity: "error", target: `link/${entry.slug}`, message: "Slug is empty." });
      continue;
    }
    if (original && original !== label) {
      issues.push({
        severity: "error",
        target: `link/${original}`,
        message:
          `Slug was published as "${original}" and can't change, since it may be printed; it is still ` +
          `served as "${original}". Set it back, and create a new link for "${label}".`
      });
      slug = original;
    } else if (!LINK_SLUG.test(label)) {
      issues.push({
        severity: "error",
        target: `link/${label}`,
        message: `Slug "${label}" may only use lowercase letters, digits and "-".`
      });
      continue;
    }

    const to = await resolve(entry, `link/${slug}`);

    if (to) candidates.push({ entry, slug, to });
  }

  // A slug's current owner keeps it; otherwise the first listed does.
  const owned = (candidate: (typeof candidates)[number]) =>
    options.owners[candidate.slug] === candidate.entry.id ? 0 : 1;
  const claimed = new Map<string, (typeof candidates)[number]>();

  for (const candidate of [...candidates].sort((a, b) => owned(a) - owned(b))) {
    const holder = claimed.get(candidate.slug);

    if (holder) {
      issues.push({
        severity: "error",
        target: `link/${candidate.slug}`,
        message: `"${candidate.entry.name}" uses the same slug as "${holder.entry.name}"; it is left out.`
      });
      continue;
    }
    claimed.set(candidate.slug, candidate);
  }

  const served = candidates.filter((candidate) => claimed.get(candidate.slug) === candidate);
  const live = served.filter(({ entry }) => entry.published);
  const liveSlugs = new Set(live.map(({ slug }) => slug));

  for (const slug of Object.keys(options.owners).sort()) {
    if (liveSlugs.has(slug)) continue;

    issues.push({
      severity: "warning",
      target: `link/${slug}`,
      message:
        `Was published and may be printed, but /api/redirect/${slug} now goes nowhere. Republish it, ` +
        `or publish a new link with this slug.`
    });
  }

  return {
    links: served.map(({ entry, slug, to }) => ({ slug, to, updatedAt: entry.updatedAt })),
    issues,
    owners: {
      ...options.owners,
      ...Object.fromEntries(live.map(({ entry, slug }) => [slug, entry.id]))
    }
  };
};

const sameOwners = (a: Record<string, string>, b: Record<string, string>): boolean => {
  const keys = Object.keys(a);

  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};
const readLinkState = async (kv: KVNamespace): Promise<LinkState> => {
  return (await kv.get<LinkState>(LINK_STATE_KEY, "json")) ?? { owners: {}, version: 0 };
};
/** Record the owners if they changed; returns whether they did. */
const writeLinkState = async (
  kv: KVNamespace,
  state: LinkState,
  owners: Record<string, string>
): Promise<boolean> => {
  if (sameOwners(state.owners, owners)) return false;

  await kv.put(LINK_STATE_KEY, JSON.stringify({ owners, version: state.version + 1 }));

  return true;
};

export { DESTINATIONS, LINK_SLUG, buildLinks, parseResource, readLinkState, writeLinkState };
export type { BuiltLinks, LinkOptions, LinkState };
