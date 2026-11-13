import { getContentFieldKey } from "./blocks";
import type { ContentNode } from "./types";

/**
 * Ro/Box field rules: a select property (the control) decides which of some other fields an entry
 * has. A field its value selects is required, and filled in before publishing; one it doesn't
 * select can't be added; `optional` fields may be added for their value, but aren't required. The
 * rules apply to any schema with the fields they name (by key), e.g.
 * Resources' Kind / Body / File / Author / Organisation / Thumbnail and Short Links' Destination / File / Resource / URL.
 */
interface FieldRuleDefinition {
  /** Key of the select property. */
  control: string;
  /** For each control value, the keys of the fields it selects. */
  cases: Record<string, string[]>;
  /**
   * For some control values, keys of fields the entry may have but doesn't need. The other values
   * rule them out. A schema without one of them still follows the rule.
   */
  optional?: Record<string, string[]>;
}
/** A field of the entry's schema, as the editor and the server both have it. */
interface RuleSchemaField {
  id: string;
  kind: "fragment" | "property";
  label: string;
  type?: string;
  options?: string[];
}
interface FieldRule {
  controlID: string;
  controlLabel: string;
  /** Required field IDs by control value. */
  cases: Map<string, string[]>;
  /** Allowed but not required field IDs by control value. */
  optional: Map<string, string[]>;
  /** Every field ID any case selects, required or not. */
  governedIDs: Set<string>;
}
/** A schema field present in the entry. */
interface EntryFieldState {
  fieldID: string;
  value?: unknown;
  /** Fragments: whether there's no content yet. */
  empty?: boolean;
}
interface FieldRuleOutcome {
  /** Fields the control's value selects, so the entry must have them. */
  required: Set<string>;
  /** Fields the control's value doesn't select, so the entry can't have them. */
  excluded: Set<string>;
  /** Why a field is required or excluded, e.g. "Kind is article". */
  reasons: Map<string, string>;
}
interface FieldProblem {
  /** The field it's about; for a missing field, the one that should be added. */
  fieldID: string;
  /**
   * - `missing`: a required field isn't in the entry.
   * - `excluded`: a field the control doesn't select is in the entry.
   * - `empty`: a required field has no value yet.
   * - `invalid`: the value has the wrong format.
   */
  code: "missing" | "excluded" | "empty" | "invalid";
  message: string;
}

const FIELD_RULE_DEFINITIONS: FieldRuleDefinition[] = [
  // Resources
  {
    control: "kind",
    cases: { article: ["body"], file: ["file"] },
    optional: { article: ["author", "organisation", "thumbnail"] }
  },
  // Short Links
  {
    control: "destination",
    cases: { file: ["file"], resource: ["resource"], url: ["url"] }
  }
];
/** `/api/redirect/<slug>` on the website, e.g. `box-lid-v2`. */
const SHORT_LINK_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SHORT_LINK_SLUG_LENGTH = 64;
const SHORT_LINK_BASE_URL = "https://robox.com.au/api/redirect/";
/** A Short Link's Resource: an `entry:` link to a resource; older links use `<group>/<slug>`. */
const RESOURCE_REFERENCE = /^entry:ent_[A-Za-z\d]{1,22}$/;
const LEGACY_RESOURCE_REFERENCE = /^[a-z0-9-]+\/[a-z0-9-]+$/;

const getFieldKey = (field: Pick<RuleSchemaField, "kind" | "label">): string =>
  getContentFieldKey(field.kind, field.label);
const getFieldRules = (fields: RuleSchemaField[]): FieldRule[] => {
  const fieldsByKey = new Map(
    fields.map((field) => [`${field.kind}:${getFieldKey(field)}`, field])
  );
  const findField = (key: string): RuleSchemaField | undefined => {
    return fieldsByKey.get(`property:${key}`) ?? fieldsByKey.get(`fragment:${key}`);
  };

  return FIELD_RULE_DEFINITIONS.flatMap((definition): FieldRule[] => {
    const control = fieldsByKey.get(`property:${definition.control}`);
    const values = Object.keys(definition.cases);

    if (control?.type !== "select" || !values.every((value) => control.options?.includes(value))) {
      return [];
    }

    const cases = new Map<string, string[]>();

    for (const value of values) {
      const caseFields = definition.cases[value].map(findField);

      // A schema without one of the fields doesn't follow the rule.
      if (caseFields.some((field) => !field)) return [];

      cases.set(
        value,
        caseFields.map((field) => field!.id)
      );
    }

    const optional = new Map<string, string[]>();

    for (const [value, keys] of Object.entries(definition.optional ?? {})) {
      const ids = keys.flatMap((key) => findField(key)?.id ?? []);

      if (ids.length) optional.set(value, ids);
    }

    return [
      {
        controlID: control.id,
        controlLabel: control.label,
        cases,
        optional,
        governedIDs: new Set([...cases.values(), ...optional.values()].flat())
      }
    ];
  });
};
const getFieldRuleOutcome = (
  rules: FieldRule[],
  values: ReadonlyMap<string, unknown>
): FieldRuleOutcome => {
  const outcome: FieldRuleOutcome = {
    required: new Set(),
    excluded: new Set(),
    reasons: new Map()
  };
  const allowedIDs = new Set<string>();

  for (const rule of rules) {
    const value = values.get(rule.controlID);
    const selected = typeof value === "string" ? rule.cases.get(value) : undefined;
    const allowed = typeof value === "string" ? rule.optional.get(value) : undefined;
    const reason = `${rule.controlLabel} is ${typeof value === "string" && value ? value : "not set"}`;

    for (const fieldID of rule.governedIDs) {
      outcome.reasons.set(fieldID, reason);

      if (selected?.includes(fieldID)) {
        outcome.required.add(fieldID);
      } else if (allowed?.includes(fieldID)) {
        allowedIDs.add(fieldID);
      } else if (selected) {
        outcome.excluded.add(fieldID);
      }
    }
  }

  // A field one rule selects or allows isn't excluded by another.
  for (const fieldID of [...outcome.required, ...allowedIDs]) outcome.excluded.delete(fieldID);

  return outcome;
};
/** Lowercase letters, digits and single dashes, e.g. "Box lid (v2)" → "box-lid-v2". */
const slugify = (text: string): string => {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SHORT_LINK_SLUG_LENGTH)
    .replace(/-+$/g, "");
};
/** A full https URL with a host name, e.g. https://example.com/page. */
const HTTPS_URL = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#][^\s]*)?$/i;
const isHttpsURL = (value: string): boolean => HTTPS_URL.test(value);
const isEmptyValue = (value: unknown): boolean => {
  return (
    value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)
  );
};
/** Whether a schema is the Short Links one: a Slug that the website serves links under. */
const isShortLinkSchema = (fields: RuleSchemaField[]): boolean => {
  const keys = new Set(fields.map((field) => `${field.kind}:${getFieldKey(field)}`));

  return keys.has("property:slug") && keys.has("property:destination");
};
/** A problem with a single value, regardless of the rest of the entry. */
const getValueProblem = (
  field: RuleSchemaField,
  value: unknown,
  shortLink: boolean
): string | null => {
  if (typeof value !== "string" || !value) return null;

  const key = getFieldKey(field);

  if (field.kind === "property" && field.type === "url" && !isHttpsURL(value)) {
    return "Enter a full https:// address, e.g. https://example.com/page";
  }

  if (shortLink && key === "slug") {
    if (value.length > MAX_SHORT_LINK_SLUG_LENGTH) {
      return `Keep it to ${MAX_SHORT_LINK_SLUG_LENGTH} characters or fewer`;
    }

    if (!SHORT_LINK_SLUG.test(value)) {
      return `Use lowercase letters, numbers and single dashes, e.g. "${slugify(value) || "box-lid"}"`;
    }
  }

  if (
    shortLink &&
    key === "resource" &&
    !RESOURCE_REFERENCE.test(value) &&
    !LEGACY_RESOURCE_REFERENCE.test(value)
  ) {
    return "Pick a resource from the list";
  }

  return null;
};
const getEmptyMessage = (field: RuleSchemaField, reason?: string): string => {
  const suffix = reason ? ` (${reason})` : "";

  if (field.kind === "fragment") return `Add content to ${field.label}${suffix}`;
  if (field.type === "file") return `Upload a file${suffix}`;
  if (field.type === "select") return `Choose a ${field.label}`;

  return `${field.label} is required${suffix}`;
};
/**
 * What to fix before the entry can be published, in schema order. Only Ro/Box rules: structure is
 * checked against the schema separately.
 */
const getFieldProblems = (
  fields: RuleSchemaField[],
  entryFields: EntryFieldState[]
): FieldProblem[] => {
  const rules = getFieldRules(fields);
  const shortLink = isShortLinkSchema(fields);
  const present = new Map(entryFields.map((field) => [field.fieldID, field]));
  const values = new Map(entryFields.map((field) => [field.fieldID, field.value]));
  const outcome = getFieldRuleOutcome(rules, values);
  const controlIDs = new Set(rules.map((rule) => rule.controlID));
  const problems: FieldProblem[] = [];

  for (const field of fields) {
    const state = present.get(field.id);
    const reason = outcome.reasons.get(field.id);
    const key = getFieldKey(field);

    if (outcome.excluded.has(field.id)) {
      if (state) {
        problems.push({
          fieldID: field.id,
          code: "excluded",
          message: `${field.label} isn't used when ${reason}; remove it`
        });
      }

      continue;
    }

    const required =
      outcome.required.has(field.id) || controlIDs.has(field.id) || (shortLink && key === "slug");

    if (!state) {
      if (required) {
        problems.push({
          fieldID: field.id,
          code: "missing",
          message: `${field.label} is required${reason ? ` when ${reason}` : ""}`
        });
      }

      continue;
    }

    const empty = field.kind === "fragment" ? state.empty === true : isEmptyValue(state.value);

    if (empty) {
      if (required) {
        problems.push({
          fieldID: field.id,
          code: "empty",
          message: getEmptyMessage(field, outcome.required.has(field.id) ? reason : undefined)
        });
      }

      continue;
    }

    const problem =
      field.kind === "property" ? getValueProblem(field, state.value, shortLink) : null;

    if (problem) problems.push({ fieldID: field.id, code: "invalid", message: problem });
  }

  return problems;
};
/** Whether a fragment's content has nothing in it yet, e.g. only empty paragraphs. */
const isEmptyFragmentContent = (content: ContentNode[] | undefined): boolean => {
  const hasContent = (node: ContentNode): boolean => {
    if (node.type === "text") return Boolean(node.text?.trim());
    if (node.type !== "paragraph" && node.type !== "hardBreak") return true;

    return Boolean(node.content?.some(hasContent));
  };

  return !content?.some(hasContent);
};
/** The schema fields in a document's root, e.g. to check them with `getFieldProblems`. */
const getEntryFieldStates = (document: ContentNode): EntryFieldState[] => {
  return (document.content || []).flatMap((node): EntryFieldState[] => {
    const fieldID = node.attrs?.schemaFieldID;

    if (typeof fieldID !== "string") return [];
    if (node.type === "property") return [{ fieldID, value: node.attrs?.value }];
    if (node.type === "fragment") return [{ fieldID, empty: isEmptyFragmentContent(node.content) }];

    return [];
  });
};

export {
  getEntryFieldStates,
  getFieldKey,
  getFieldProblems,
  getFieldRuleOutcome,
  getFieldRules,
  isEmptyFragmentContent,
  isHttpsURL,
  isShortLinkSchema,
  LEGACY_RESOURCE_REFERENCE,
  MAX_SHORT_LINK_SLUG_LENGTH,
  RESOURCE_REFERENCE,
  SHORT_LINK_BASE_URL,
  SHORT_LINK_SLUG,
  slugify
};
export type { EntryFieldState, FieldProblem, FieldRule, FieldRuleOutcome, RuleSchemaField };
