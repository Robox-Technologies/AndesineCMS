// Internal links point to entries by ID, with an optional anchor.
const ENTRY_LINK = /^entry:ent_[A-Za-z\d]{1,22}(?:#\S*)?$/;
// Links to files uploaded to the entry, e.g. a PDF, point to the asset by ID.
const ASSET_LINK = /^asset:ast_[A-Za-z\d]{1,22}$/;

const validateURL = (value: string): string | null => {
  const href = value.trim();

  if (!href) return null;
  if (ENTRY_LINK.test(href) || ASSET_LINK.test(href)) return href;

  try {
    const url = new URL(href);

    return ["http:", "https:", "mailto:"].includes(url.protocol) ? href : null;
  } catch {
    return null;
  }
};

/** A link of typed text: a URL or an entry link, or with `paths` a site path, e.g. `/blog`. */
const toLinkHref = (text: string, paths = false): string | null => {
  const isPath = paths && text.startsWith("/") && !text.startsWith("//");

  return isPath ? text : validateURL(text);
};

export { toLinkHref, validateURL };
