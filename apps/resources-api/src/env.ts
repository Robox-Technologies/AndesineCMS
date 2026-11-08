interface Env {
  ANDESINE_API_URL: string;
  PUBLIC_URL: string;
  RESOURCES_PATH: string;
  GROUPS_PATH: string;
  LINKS_PATH: string;
  /** read:publishing */
  ANDESINE_READ_KEY: string;
  /** read:entries + read:collections, for ?status=draft */
  ANDESINE_DRAFT_KEY?: string;
  /** publishing, to unpublish deleted content */
  ANDESINE_PUBLISH_KEY?: string;
  ANDESINE_WEBHOOK_SECRET?: string;
  DRAFT_TOKEN?: string;
  SITE_BUILD_HOOK_URL?: string;
  /** Slug history: resource renames (`slug-state`) and published short links (`link-state`). */
  SLUGS: KVNamespace;
}

export type { Env };
