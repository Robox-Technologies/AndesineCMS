import { createClient, paginate } from "@andesine/sdk";
import { toContentSlug } from "@andesine/sdk/slug";
import {
  apiFetch,
  Badge,
  Button,
  Dialog,
  EXTENSION_API_URL,
  Input,
  Item,
  List,
  notify,
  Select,
  Stack,
  Text
} from "@andesine/extensions/solid";
import { createResource, createSignal, For, Show } from "solid-js";

// Must match the seed and the Resources API (RESOURCES_PATH / GROUPS_PATH).
const RESOURCES_PATH = "/resources";
const GROUPS_PATH = "/resource-groups";
const RESERVED = new Set(["python-reference"]);
const ACCENTS = ["red", "yellow", "green", "blue"];

interface GroupRow {
  slug: string;
  name: string;
  problems: string[];
}

const client = createClient({ baseURL: EXTENSION_API_URL, fetch: apiFetch });
const value = (properties: Record<string, { value: unknown }>, key: string) =>
  String(properties[key]?.value ?? "").trim();

/** Every group collection, in sidebar order, with what the website would reject about it. */
const loadGroups = async (): Promise<GroupRow[]> => {
  const [root, settingsRoot] = await Promise.all([
    client.collections.get({ collectionSlugPath: RESOURCES_PATH }),
    client.collections.get({ collectionSlugPath: GROUPS_PATH }).catch(() => null)
  ]);
  const collections = [];
  const settings = new Map<string, Record<string, { value: unknown }>>();

  for await (const collection of paginate((cursor) =>
    client.collections.list({ collectionID: root.id, limit: 100, ...(cursor ? { cursor } : {}) })
  )) {
    collections.push(collection);
  }

  if (settingsRoot) {
    for await (const entry of paginate((cursor) =>
      client.entries.list({
        collectionID: settingsRoot.id,
        limit: 100,
        ...(cursor ? { cursor } : {})
      })
    )) {
      const details = await client.entries.get({ id: entry.id });

      settings.set(entry.name, details.properties);
    }
  }

  return collections.map((collection) => {
    const slug = collection.slugPath.split("/").pop() ?? "";
    const properties = settings.get(slug);
    const problems: string[] = [];

    if (RESERVED.has(slug)) problems.push(`"${slug}" is reserved for the Library Reference`);
    if (!properties) problems.push(`No settings entry "${slug}" in Resource Groups`);
    else {
      if (!value(properties, "title")) problems.push("No title");
      if (!value(properties, "tag")) problems.push("No tag");
      if (!value(properties, "blurb")) problems.push("No blurb");
      if (!ACCENTS.includes(value(properties, "accent"))) problems.push("No accent");
    }

    return { slug, name: collection.name, problems };
  });
};

/** Left panel: resource groups at a glance, and a one-step way to add one. */
export const GroupsPanel = () => {
  const [groups, { refetch }] = createResource(loadGroups);
  const [creating, setCreating] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [form, setForm] = createSignal({ title: "", tag: "", blurb: "", accent: "blue" });
  const field = (key: keyof ReturnType<typeof form>) => (input: string) =>
    setForm({ ...form(), [key]: input });
  const slug = () => toContentSlug(form().title || "untitled");
  const create = async () => {
    const { title, tag, blurb, accent } = form();

    if (!title.trim() || !tag.trim() || !blurb.trim()) return setError("Fill in every field.");
    if (RESERVED.has(slug())) return setError(`"${slug()}" is reserved.`);

    setSaving(true);
    setError(null);

    try {
      const collection = await client.collections.create({
        name: title.trim(),
        parentSlugPath: RESOURCES_PATH
      });
      const groupSlug = collection.slugPath.split("/").pop()!;
      const property = (name: string, text: string) =>
        `<Property name=${JSON.stringify(name)} value=${JSON.stringify(text.trim())} />`;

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
      await notify(
        `Created ${title.trim()}. Publish its settings entry to show it on the website.`
      );
      setCreating(false);
      setForm({ title: "", tag: "", blurb: "", accent: "blue" });
      await refetch();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The group could not be created");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack gap="small">
      <Text size="sm" tone="muted">
        Order here follows the Resources collection; drag collections in the sidebar to reorder.
      </Text>
      <Show when={!groups.error} fallback={<Text tone="danger">Resources could not be read.</Text>}>
        <List emptyLabel="No groups yet" emptyIcon="i-lucide:layout-grid">
          <For each={groups() ?? []}>
            {(group) => (
              <Item
                label={group.name}
                icon="i-lucide:folder"
                tone={group.problems.length ? "warning" : "success"}
                details={[group.slug, ...group.problems]}
              >
                <Show when={group.problems.length}>
                  <Badge tone="warning">{group.problems.length}</Badge>
                </Show>
              </Item>
            )}
          </For>
        </List>
      </Show>
      <Stack direction="row" gap="small">
        <Button icon="i-lucide:plus" onClick={() => setCreating(true)}>
          New resource group
        </Button>
        <Button variant="ghost" onClick={() => refetch()}>
          Refresh
        </Button>
      </Stack>
      <Show when={creating()}>
        <Dialog
          title="New resource group"
          description="Creates the collection in Resources and its settings in Resource Groups."
          size="small"
          onClose={() => setCreating(false)}
        >
          <Stack gap="medium">
            <Input
              label="Title"
              value={form().title}
              placeholder="Worksheets"
              onInput={field("title")}
            />
            <Text size="xs" tone="muted">
              URL: /resources/{slug()}
            </Text>
            <Input label="Tag" value={form().tag} placeholder="Practise" onInput={field("tag")} />
            <Input
              label="Blurb"
              value={form().blurb}
              placeholder="One sentence for the index card."
              onInput={field("blurb")}
            />
            <Select
              value={form().accent}
              options={ACCENTS.map((accent) => ({ value: accent, label: accent }))}
              onChange={field("accent")}
            />
            <Show when={error()}>{(message) => <Text tone="danger">{message()}</Text>}</Show>
            <Stack direction="row" gap="small" justify="end">
              <Button onClick={() => setCreating(false)}>Cancel</Button>
              <Button variant="primary" loading={saving()} onClick={create}>
                Create
              </Button>
            </Stack>
          </Stack>
        </Dialog>
      </Show>
    </Stack>
  );
};
