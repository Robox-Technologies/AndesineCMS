import {
  Button,
  Card,
  createRef,
  Dialog,
  IconButton,
  Input,
  ScrollShadow,
  Select,
  Skeleton,
  Tooltip
} from "@andesine/components";
import { toContentSlug } from "@andesine/sdk/slug";
import { createResource, createSignal, For, Show, type Component } from "solid-js";
import { useNotify } from "#web/context/notifications";
import { client } from "#web/lib/api";

// Ro/Box resource groups. Must match the seed and the Resources API (RESOURCES_PATH, GROUPS_PATH).
const RESOURCES_PATH = "/resources";
const GROUPS_PATH = "/resource-groups";
const RESERVED = new Set(["python-reference"]);
const ACCENTS = ["red", "yellow", "green", "blue"];
// Must match the Resources API's MAX_DESCRIPTION_LENGTH.
const MAX_DESCRIPTION_LENGTH = 160;
const EMPTY_FORM = { title: "", tag: "", blurb: "", accent: "blue" };

interface GroupRow {
  id: string;
  slug: string;
  name: string;
  problems: string[];
}
type Properties = Record<string, { value: unknown }>;

const readValue = (properties: Properties, key: string) => {
  return String(properties[key]?.value ?? "").trim();
};
const listAll = async <T,>(
  load: (cursor?: string) => Promise<{ data: T[]; pagination: { nextCursor?: string | null } }>
): Promise<T[]> => {
  const items: T[] = [];
  let cursor: string | undefined;

  do {
    const page = await load(cursor);

    items.push(...page.data);
    cursor = page.pagination.nextCursor ?? undefined;
  } while (cursor);

  return items;
};
/** Every group collection, in sidebar order, with what the website would reject about it. */
const loadGroups = async (): Promise<GroupRow[]> => {
  const [root, settingsRoot] = await Promise.all([
    client.collections.get({ collectionSlugPath: RESOURCES_PATH }),
    client.collections.get({ collectionSlugPath: GROUPS_PATH }).catch(() => null)
  ]);
  const collections = await listAll((cursor) => {
    return client.collections.list({ collectionID: root.id, limit: 100, cursor });
  });
  const settings = new Map<string, Properties>();

  if (settingsRoot) {
    const entries = await listAll((cursor) => {
      return client.entries.list({ collectionID: settingsRoot.id, limit: 100, cursor });
    });
    const details = await Promise.all(entries.map(({ id }) => client.entries.get({ id })));

    for (const [index, entry] of entries.entries()) {
      settings.set(entry.name, details[index].properties as Properties);
    }
  }

  // What the website would reject about each item: its description and, for files, the file.
  const itemProblems = await Promise.all(
    collections.map(async (collection) => {
      const entries = await listAll((cursor) => {
        return client.entries.list({ collectionID: collection.id, limit: 100, cursor });
      });
      const details = await Promise.all(entries.map(({ id }) => client.entries.get({ id })));

      return details.flatMap((entry) => {
        const properties = entry.properties as Properties;
        const description = readValue(properties, "description");
        const problems: string[] = [];

        if (!description) problems.push(`"${entry.name}": no description`);
        if (description.length > MAX_DESCRIPTION_LENGTH) {
          problems.push(
            `"${entry.name}": description is ${description.length} characters (max ${MAX_DESCRIPTION_LENGTH})`
          );
        }
        if (readValue(properties, "kind") === "file" && !readValue(properties, "file")) {
          problems.push(`"${entry.name}": no file`);
        }

        return problems;
      });
    })
  );

  return collections.map((collection, collectionIndex) => {
    const slug = collection.slugPath.split("/").pop() ?? "";
    const properties = settings.get(slug);
    const problems: string[] = [];

    if (RESERVED.has(slug)) problems.push(`"${slug}" is reserved for the Library Reference`);

    if (!properties) {
      problems.push(`No settings entry "${slug}" in Resource Groups`);
    } else {
      if (!readValue(properties, "title")) problems.push("No title");
      if (!readValue(properties, "tag")) problems.push("No tag");
      if (!readValue(properties, "blurb")) problems.push("No blurb");
      if (!ACCENTS.includes(readValue(properties, "accent"))) problems.push("No accent");
    }
    problems.push(...itemProblems[collectionIndex]);

    return { id: collection.id, slug, name: collection.name, problems };
  });
};

interface NewGroupDialogProps {
  opened: boolean;
  onClose(): void;
  onCreated(): void;
}

/** Creates the collection in Resources and its settings entry in Resource Groups. */
const NewGroupDialog: Component<NewGroupDialogProps> = (props) => {
  const notify = useNotify();
  const [form, setForm] = createSignal(EMPTY_FORM);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal("");
  const slug = () => toContentSlug(form().title || "untitled");
  const field = (key: keyof typeof EMPTY_FORM) => (value: string) => {
    setForm({ ...form(), [key]: value });
  };
  const close = () => {
    setForm(EMPTY_FORM);
    setError("");
    props.onClose();
  };
  const create = async () => {
    const { title, tag, blurb, accent } = form();

    if (!title.trim() || !tag.trim() || !blurb.trim()) return setError("Fill in every field.");
    if (RESERVED.has(slug())) return setError(`"${slug()}" is reserved.`);

    setSaving(true);
    setError("");

    try {
      const collection = await client.collections.create({
        name: title.trim(),
        parentSlugPath: RESOURCES_PATH
      });
      const groupSlug = collection.slugPath.split("/").pop()!;
      const property = (name: string, text: string) => {
        return `<Property name=${JSON.stringify(name)} value=${JSON.stringify(text.trim())} />`;
      };

      await client.entries.create({
        collectionSlugPath: GROUPS_PATH,
        mdx: [
          `# ${groupSlug}`,
          property("Title", title),
          property("Tag", tag),
          property("Blurb", blurb),
          property("Accent", accent)
        ].join("\n\n")
      });
      notify({
        type: "success",
        text: `Created ${title.trim()}. Publish its settings entry to show it on the website.`
      });
      props.onCreated();
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The group could not be created");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      opened={props.opened}
      onOverlayClick={close}
      size="small"
      aria-label="New resource group"
    >
      <div class="flex flex-col gap-0.5">
        <h3 class="text-lg font-semibold leading-tight">New resource group</h3>
        <p class="text-sm leading-tight text-gray-400">
          Creates the collection in Resources and its settings in Resource Groups.
        </p>
      </div>
      <form
        class="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <Input
          label="Title"
          color="contrast"
          variant="outlined"
          placeholder="Worksheets"
          value={form().title}
          setValue={field("title")}
        />
        <span class="text-xs text-gray-400">URL: /resources/{slug()}</span>
        <Input
          label="Tag"
          color="contrast"
          variant="outlined"
          placeholder="Practise"
          value={form().tag}
          setValue={field("tag")}
        />
        <Input
          label="Blurb"
          color="contrast"
          variant="outlined"
          placeholder="One sentence for the index card."
          value={form().blurb}
          setValue={field("blurb")}
        />
        <Select
          title="Accent"
          value={form().accent}
          options={ACCENTS.map((accent) => ({ value: accent, label: accent }))}
          setValue={field("accent")}
        />
        <Show when={error()}>
          <span class="text-sm text-red-500">{error()}</span>
        </Show>
        <div class="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving()}>
            Create
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

/** Left panel: resource groups at a glance, and a one-step way to add one. */
const GroupsPanel: Component = () => {
  const [groups, { refetch }] = createResource(loadGroups);
  const [creating, setCreating] = createSignal(false);
  const [scrollableContainerRef, setScrollableContainerRef] = createRef<HTMLElement | null>(null);

  return (
    <div class="relative flex min-h-0 w-full md:flex-1">
      <div class="pointer-events-none absolute inset-y-0 left-0 right-3 overflow-hidden">
        <ScrollShadow
          color="panel"
          offset={{ top: "2.25rem" }}
          scrollableContainerRef={scrollableContainerRef}
        />
      </div>
      <div
        ref={setScrollableContainerRef}
        class="relative flex min-h-0 w-full flex-col scrollbar-panel scrollbar-hover overflow-y-auto px-1 pb-1 md:flex-1"
      >
        <div class="sticky top-0 z-20 -mx-1 flex h-9 shrink-0 items-center gap-1 px-1 bg-white md:bg-gray-100">
          <h2 class="flex-1 text-2xl font-semibold">Groups</h2>
          <Tooltip content="Refresh">
            <IconButton
              variant="ghost"
              icon="i-lucide:refresh-cw"
              loading={groups.loading}
              onClick={() => refetch()}
            />
          </Tooltip>
          <Tooltip content="New resource group">
            <IconButton variant="ghost" icon="i-lucide:plus" onClick={() => setCreating(true)} />
          </Tooltip>
        </div>
        <p class="pb-2 text-sm text-gray-400">
          Order follows the Resources collection; drag collections in the explorer to reorder.
        </p>
        <Show
          when={!groups.error}
          fallback={<p class="text-sm text-red-500">Resources could not be read.</p>}
        >
          <Show when={groups()} fallback={<Skeleton class={["h-12 w-full", "h-12 w-full"]} />}>
            {(rows) => (
              <div class="flex flex-col gap-1">
                <For each={rows()} fallback={<p class="text-sm text-gray-400">No groups yet</p>}>
                  {(group) => (
                    <Card class="flex flex-col gap-0.5 rounded-lg px-2 py-1.5" color="contrast">
                      <div class="flex items-center gap-1.5">
                        <div
                          class={
                            group.problems.length
                              ? "i-lucide:circle-alert h-4 w-4 text-amber-500"
                              : "i-lucide:circle-check h-4 w-4 text-green-600"
                          }
                        />
                        <span class="flex-1 truncate font-medium">{group.name}</span>
                        <span class="font-mono text-xs text-gray-400">{group.slug}</span>
                      </div>
                      <For each={group.problems}>
                        {(problem) => <span class="pl-5.5 text-xs text-amber-600">{problem}</span>}
                      </For>
                    </Card>
                  )}
                </For>
              </div>
            )}
          </Show>
        </Show>
      </div>
      <NewGroupDialog
        opened={creating()}
        onClose={() => setCreating(false)}
        onCreated={() => refetch()}
      />
    </div>
  );
};

export { GroupsPanel };
