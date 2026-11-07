import { toMDX } from "@andesine/converters/mdx";
import type { ContentNode } from "@robox/resources-markdown";

/** Minimal frontmatter: `key: value` lines, values optionally quoted; numbers parsed. */
const parseFrontmatter = (
  source: string
): { data: Record<string, string | number>; body: string } => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);

  if (!match) return { data: {}, body: source };

  const data: Record<string, string | number> = {};

  for (const line of match[1]!.split(/\r?\n/)) {
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);

    if (!pair) continue;

    let value = pair[2]!.trim();

    if (/^(['"]).*\1$/.test(value)) {
      value = value[0] === '"' ? JSON.parse(value) : value.slice(1, -1).replaceAll("''", "'");
    }
    data[pair[1]!] = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
  }

  return { data, body: source.slice(match[0].length) };
};
const propertyMDX = (name: string, value: string) =>
  `<Property name=${JSON.stringify(name)} value=${JSON.stringify(value)} />`;
/** The whole entry as MDX: title, properties, then the Body fragment. */
const entryMDX = async (
  title: string,
  properties: Record<string, string>,
  body?: ContentNode
): Promise<string> => {
  const parts = [
    `# ${title}`,
    ...Object.entries(properties).map(([name, value]) => propertyMDX(name, value))
  ];

  if (body) {
    const mdx = await toMDX(body, {
      title: "omit",
      imageURL: (node) => String(node.attrs?.assetID ?? "")
    });

    parts.push(`<Fragment name="Body">\n${mdx.trim()}\n</Fragment>`);
  }

  return `${parts.join("\n\n")}\n`;
};

export { entryMDX, parseFrontmatter };
