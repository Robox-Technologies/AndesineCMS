import type { RawResources } from "./source";
import type { Redirect } from "./types";

interface SlugState {
  /** Last seen public path of each published entry, by entry ID. */
  paths: Record<string, string>;
  redirects: Redirect[];
}

const STATE_KEY = "slug-state";

/** Public paths of published content, by entry ID. */
const currentPaths = (raw: RawResources, resourcesPath = "/resources"): Record<string, string> => {
  const base = `/${resourcesPath.split("/").filter(Boolean).join("/")}`;

  return Object.fromEntries(
    raw.groups.flatMap((group) =>
      group.entries.map((entry) => [entry.id, `${base}/${group.slug}/${entry.slug}`] as const)
    )
  );
};
/**
 * Record renames since the last snapshot. Chains collapse (a → b, b → c becomes a → c and b → c),
 * and a redirect whose source is live again is dropped, so a slug can be reused.
 */
const updateSlugState = (state: SlugState, paths: Record<string, string>, now: Date): SlugState => {
  const live = new Set(Object.values(paths));
  const redirects = new Map(state.redirects.map((redirect) => [redirect.from, redirect]));

  for (const [entryID, path] of Object.entries(paths)) {
    const previous = state.paths[entryID];

    if (!previous || previous === path) continue;

    for (const redirect of redirects.values()) {
      if (redirect.to === previous) redirect.to = path;
    }
    redirects.set(previous, { from: previous, to: path, at: now.toISOString() });
  }

  return {
    // Keep paths of unpublished entries, so republishing under a new slug still redirects.
    paths: { ...state.paths, ...paths },
    redirects: [...redirects.values()].filter(
      (redirect) => !live.has(redirect.from) && redirect.from !== redirect.to
    )
  };
};
const readSlugState = async (kv: KVNamespace): Promise<SlugState> => {
  return (await kv.get<SlugState>(STATE_KEY, "json")) ?? { paths: {}, redirects: [] };
};
const writeSlugState = (kv: KVNamespace, state: SlugState) => {
  return kv.put(STATE_KEY, JSON.stringify(state));
};

export { currentPaths, readSlugState, updateSlugState, writeSlugState };
export type { SlugState };
