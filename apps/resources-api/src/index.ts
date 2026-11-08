import { createClient } from "@andesine/sdk";
import { verifyWebhookRequest, WebhookVerificationError } from "@andesine/sdk/webhooks";
import type { Env } from "./env";
import { readLinkState, writeLinkState } from "./links";
import { currentPaths, readSlugState, updateSlugState, writeSlugState } from "./redirects";
import { buildResources, type BuiltResources } from "./resources";
import {
  createDraftSource,
  createPublishedSource,
  isNotFound,
  type RawResources,
  type ResourceSource,
  type SourceConfig
} from "./source";
import type { Status } from "./types";

const json = (body: unknown, init: ResponseInit = {}) => {
  const headers = new Headers(init.headers);

  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Access-Control-Allow-Origin", "*");

  return new Response(JSON.stringify(body), { ...init, headers });
};
const error = (status: number, message: string) => json({ error: message }, { status });
const sourceConfig = (env: Env): SourceConfig => ({
  apiURL: env.ANDESINE_API_URL,
  resourcesPath: env.RESOURCES_PATH || "/resources",
  groupsPath: env.GROUPS_PATH || "/resource-groups",
  linksPath: env.LINKS_PATH || "/short-links"
});
const isPreview = (request: Request, env: Env): boolean => {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");

  return Boolean(env.DRAFT_TOKEN && token && token === env.DRAFT_TOKEN);
};
const requestedStatus = (url: URL): Status | null => {
  const status = url.searchParams.get("status") ?? "published";

  return status === "published" || status === "draft" ? status : null;
};

// One build per snapshot, link state and isolate: a site build reads groups and content back to back.
let memo: { version: string; built: BuiltResources; raw: RawResources } | null = null;

const load = async (env: Env, status: Status) => {
  const config = sourceConfig(env);
  const published = createPublishedSource(config, env.ANDESINE_READ_KEY);
  const source: ResourceSource =
    status === "draft" ? createDraftSource(config, env.ANDESINE_DRAFT_KEY!, published) : published;
  const [raw, linkState] = await Promise.all([source.load(), readLinkState(env.SLUGS)]);
  const version = `${raw.version}.${linkState.version}`;

  if (status === "published" && memo?.version === version) return memo;

  const built = await buildResources(raw, {
    status,
    publicURL: env.PUBLIC_URL,
    source,
    resourcesPath: config.resourcesPath,
    linkOwners: linkState.owners
  });
  const result = { version, built, raw };

  if (status === "published") memo = result;

  return result;
};
/** Serve a read with an ETag tied to the snapshot, so repeat builds get 304s. */
const read = async (
  request: Request,
  env: Env,
  url: URL,
  select: (built: BuiltResources) => unknown | Response
) => {
  const status = requestedStatus(url);

  if (!status) return error(400, "status must be published or draft");
  if (status === "draft") {
    if (!isPreview(request, env)) return error(401, "Draft reads need the preview token");
    if (!env.ANDESINE_DRAFT_KEY) return error(501, "Draft reads are not configured");
  }

  const { version, built } = await load(env, status);
  const selected = select(built);

  if (selected instanceof Response) return selected;
  if (status === "draft") return json(selected, { headers: { "Cache-Control": "no-store" } });

  const etag = `W/"${version}:${url.pathname}${url.search}"`;
  const headers = { "ETag": etag, "Cache-Control": "public, max-age=60" };

  if (request.headers.get("If-None-Match") === etag)
    return new Response(null, { status: 304, headers });

  return json(selected, { headers });
};
/**
 * Stable asset URL: resolves the current published snapshot's (expiring, uncacheable) asset URL,
 * then caches the bytes at the edge by asset ID. Asset IDs are immutable uploads.
 */
const serveAsset = async (request: Request, env: Env, ctx: ExecutionContext, parts: string[]) => {
  const [entryID, assetID, variant] = parts;

  if (!entryID || !assetID || !variant) return error(404, "Not found");

  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(new URL(`/v1/assets/${entryID}/${assetID}/${variant}`, request.url));
  const cached = await cache.match(cacheKey);

  if (cached) return cached;

  const client = createClient({ baseURL: env.ANDESINE_API_URL, apiKey: env.ANDESINE_READ_KEY });
  let upstreamURL: string | undefined;

  try {
    const content = await client.content.get({ entryID, channel: "published" });

    upstreamURL = content.assets.find(
      (asset) => asset.assetID === assetID && asset.variant === variant
    )?.url;
  } catch (failure) {
    if (isNotFound(failure)) return error(404, "Not found");
    throw failure;
  }

  if (!upstreamURL) return error(404, "Not found");

  const upstream = await fetch(upstreamURL);

  if (!upstream.ok || !upstream.body) return error(502, "Asset unavailable");

  const headers = new Headers({
    "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff"
  });
  const disposition = upstream.headers.get("Content-Disposition");

  if (disposition) headers.set("Content-Disposition", disposition);

  const response = new Response(upstream.body, { status: 200, headers });

  ctx.waitUntil(cache.put(cacheKey, response.clone()));

  return response;
};
/**
 * Andesine webhook: publish/unpublish advance the channel (→ rebuild); deletes leave content in the
 * published snapshot, so they are unpublished here, which advances the channel in turn.
 */
const handleHook = async (request: Request, env: Env, ctx: ExecutionContext) => {
  if (!env.ANDESINE_WEBHOOK_SECRET) return error(501, "Webhook secret is not configured");

  let event;

  try {
    event = await verifyWebhookRequest(request, { secret: env.ANDESINE_WEBHOOK_SECRET });
  } catch (failure) {
    if (failure instanceof WebhookVerificationError) return error(401, failure.code);
    throw failure;
  }

  if (event.test) return json({ ok: true, test: true });

  const publisher = env.ANDESINE_PUBLISH_KEY
    ? createClient({ baseURL: env.ANDESINE_API_URL, apiKey: env.ANDESINE_PUBLISH_KEY, retries: 2 })
    : null;
  const work = async () => {
    switch (event.type) {
      case "entry.deleted":
        await publisher?.publishing
          .unpublishEntry({ entryID: event.subject.id, channel: "published" })
          .catch((failure: unknown) => console.warn("unpublish entry failed", failure));
        break;
      case "collection.deleted":
        await publisher?.publishing
          .unpublishCollection({ collectionID: event.subject.id, channel: "published" })
          .catch((failure: unknown) => console.warn("unpublish collection failed", failure));
        break;
      case "publishing.channel_advanced": {
        if (event.subject.code !== "published") break;

        memo = null;

        const { raw, built } = await load(env, "published");
        const state = await readSlugState(env.SLUGS);

        // Remember every published short link slug, so one that goes missing is reported.
        if (await writeLinkState(env.SLUGS, await readLinkState(env.SLUGS), built.linkOwners))
          memo = null;

        await writeSlugState(
          env.SLUGS,
          updateSlugState(state, currentPaths(raw, sourceConfig(env).resourcesPath), new Date())
        );

        if (env.SITE_BUILD_HOOK_URL) {
          const response = await fetch(env.SITE_BUILD_HOOK_URL, { method: "POST" });

          if (!response.ok)
            console.error("build hook failed", response.status, await response.text());
        }
        break;
      }
    }
  };

  ctx.waitUntil(work());

  return json({ ok: true }, { status: 202 });
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);

    try {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Authorization, If-None-Match",
            "Access-Control-Allow-Methods": "GET, OPTIONS"
          }
        });
      }
      if (request.method === "POST" && url.pathname === "/v1/hooks/andesine")
        return handleHook(request, env, ctx);
      if (request.method !== "GET" && request.method !== "HEAD")
        return error(405, "Method not allowed");
      if (parts[0] !== "v1")
        return url.pathname === "/health" ? json({ ok: true }) : error(404, "Not found");

      switch (parts[1]) {
        case "groups":
          return read(request, env, url, (built) => built.groups);
        case "content": {
          if (parts.length === 4) {
            const [, , group, slug] = parts;

            return read(request, env, url, (built) => {
              const item = built.content.find((candidate) => {
                return candidate.group === group && candidate.slug === slug;
              });

              return item ?? error(404, "Not found");
            });
          }
          if (parts.length !== 2) return error(404, "Not found");

          const group = url.searchParams.get("group");

          return read(request, env, url, (built) =>
            group ? built.content.filter((item) => item.group === group) : built.content
          );
        }
        case "links":
          if (parts.length !== 2) return error(404, "Not found");

          return read(request, env, url, (built) => built.links);
        case "issues":
          return read(request, env, url, (built) => built.issues);
        case "redirects":
          return json((await readSlugState(env.SLUGS)).redirects, {
            headers: { "Cache-Control": "public, max-age=60" }
          });
        case "assets":
          return serveAsset(request, env, ctx, parts.slice(2));
        default:
          return error(404, "Not found");
      }
    } catch (failure) {
      console.error(failure);

      return error(502, "The CMS could not be read");
    }
  }
} satisfies ExportedHandler<Env>;
