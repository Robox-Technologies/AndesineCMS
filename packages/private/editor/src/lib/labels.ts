/** A label with its first letter in upper case, e.g. `Note` for `note`. */
const capitalize = (label: string): string => label.charAt(0).toUpperCase() + label.slice(1);
/** An element category, the same across extensions: trimmed, single-spaced, and lower case. */
const normalizeCategory = (category?: string): string | undefined => {
  return category?.trim().replace(/\s+/g, " ").toLowerCase() || undefined;
};

/** Categories whose names don't read right capitalized, e.g. brand names. */
const CATEGORY_LABELS: Record<string, string> = { "ro/box": "Ro/Box" };
/** The slash menu group's label for a normalized category. */
const categoryLabel = (category: string): string =>
  CATEGORY_LABELS[category] ?? capitalize(category);

export { capitalize, categoryLabel, normalizeCategory };
