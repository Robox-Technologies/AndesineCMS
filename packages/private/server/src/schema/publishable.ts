import {
  contents,
  entries,
  entryVersions,
  publishingChannels,
  publishingSnapshotEntries,
  type DatabaseTransaction as Database
} from "@andesine/server/database";
import {
  getEntryFieldStates,
  getFieldKey,
  getFieldProblems,
  isShortLinkSchema,
  RESOURCE_REFERENCE,
  SHORT_LINK_BASE_URL,
  type ContentNode,
  type RuleSchemaField
} from "@andesine/document";
import { toUUID } from "@andesine/contracts/primitives";
import type { ContentSchemaIssue } from "@andesine/contracts/schema";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { contentSchemaInvalidError, type ContentSchemaErrorContext } from "./errors";
import { loadRecordedSchema } from "./recorded";

interface PublishableContentInput extends ContentSchemaErrorContext {
  entryID: string;
  document: ContentNode;
  channel: string;
}

const getPropertyValue = (document: ContentNode, fieldID: string): unknown => {
  return document.content?.find((node) => {
    return node.type === "property" && node.attrs?.schemaFieldID === fieldID;
  })?.attrs?.value;
};
/** The document published on the channel for an entry, if any. */
const getPublishedDocument = async (
  database: Database,
  workspaceID: string,
  channel: string,
  entryID: string
): Promise<ContentNode | null> => {
  const [row] = await database
    .select({ document: entryVersions.document })
    .from(publishingChannels)
    .innerJoin(
      publishingSnapshotEntries,
      and(
        eq(publishingSnapshotEntries.snapshotID, publishingChannels.currentSnapshotID),
        eq(publishingSnapshotEntries.entryID, entryID)
      )
    )
    .innerJoin(entryVersions, eq(entryVersions.id, publishingSnapshotEntries.versionID))
    .where(
      and(
        eq(publishingChannels.workspaceID, workspaceID),
        eq(publishingChannels.code, channel),
        isNull(publishingChannels.deletedAt)
      )
    );

  return (row?.document as ContentNode | undefined) ?? null;
};
/** Another entry, draft or published, with this value for the property. */
const findEntryWithValue = async (
  database: Database,
  workspaceID: string,
  entryID: string,
  fieldID: string,
  value: string
): Promise<string | null> => {
  const match = JSON.stringify({ content: [{ attrs: { schemaFieldID: fieldID, value } }] });
  const [draft] = await database
    .select({ name: entries.name })
    .from(contents)
    .innerJoin(entries, eq(entries.id, contents.entryID))
    .where(
      and(
        eq(contents.workspaceID, workspaceID),
        ne(contents.entryID, entryID),
        isNull(entries.deletedAt),
        sql`${contents.document} @> ${match}::jsonb`
      )
    )
    .limit(1);

  if (draft) return draft.name;

  const [published] = await database
    .select({ name: entries.name })
    .from(publishingChannels)
    .innerJoin(
      publishingSnapshotEntries,
      eq(publishingSnapshotEntries.snapshotID, publishingChannels.currentSnapshotID)
    )
    .innerJoin(entryVersions, eq(entryVersions.id, publishingSnapshotEntries.versionID))
    .innerJoin(entries, eq(entries.id, publishingSnapshotEntries.entryID))
    .where(
      and(
        eq(publishingChannels.workspaceID, workspaceID),
        isNull(publishingChannels.deletedAt),
        ne(publishingSnapshotEntries.entryID, entryID),
        sql`${entryVersions.document} @> ${match}::jsonb`
      )
    )
    .limit(1);

  return published?.name ?? null;
};
/** Short Links: a unique slug that never changes once published, to a published resource. */
const getShortLinkIssues = async (
  database: Database,
  workspaceID: string,
  input: PublishableContentInput,
  fields: RuleSchemaField[]
): Promise<ContentSchemaIssue[]> => {
  const issues: ContentSchemaIssue[] = [];
  const field = (key: string) => fields.find((candidate) => getFieldKey(candidate) === key);
  const slugField = field("slug");
  const slug = slugField && getPropertyValue(input.document, slugField.id);
  const addIssue = (fieldID: string, message: string) => {
    issues.push({ code: "not_publishable", message, path: ["content"], fieldID });
  };

  if (slugField && typeof slug === "string" && slug) {
    const published = await getPublishedDocument(
      database,
      workspaceID,
      input.channel,
      input.entryID
    );
    const publishedSlug = published && getPropertyValue(published, slugField.id);

    if (typeof publishedSlug === "string" && publishedSlug && publishedSlug !== slug) {
      addIssue(
        slugField.id,
        `This link is already published as ${SHORT_LINK_BASE_URL}${publishedSlug}, which may be printed. Change the slug back, or make a new short link`
      );
    }

    const owner = await findEntryWithValue(
      database,
      workspaceID,
      input.entryID,
      slugField.id,
      slug
    );

    if (owner !== null) addIssue(slugField.id, `"${slug}" is already used by "${owner}"`);
  }

  const resourceField = field("resource");
  const destinationField = field("destination");
  const reference = resourceField && getPropertyValue(input.document, resourceField.id);
  const destination = destinationField && getPropertyValue(input.document, destinationField.id);

  if (
    resourceField &&
    destination === "resource" &&
    typeof reference === "string" &&
    RESOURCE_REFERENCE.test(reference)
  ) {
    const targetID = toUUID(reference.slice("entry:".length));
    const [target] = await database
      .select({ name: entries.name })
      .from(entries)
      .where(
        and(
          eq(entries.workspaceID, workspaceID),
          eq(entries.id, targetID),
          isNull(entries.deletedAt)
        )
      );
    const published =
      target && (await getPublishedDocument(database, workspaceID, input.channel, targetID));

    if (!target) {
      addIssue(resourceField.id, "The resource it points to was deleted; pick another");
    } else if (!published) {
      addIssue(resourceField.id, `Publish "${target.name}" first, as the link points to it`);
    }
  }

  return issues;
};
/**
 * Ro/Box rules for publishing, after the content matched its schema: the fields Kind or
 * Destination select, filled in, and valid short links. Throws CONTENT_SCHEMA_INVALID (409).
 */
const assertPublishableContent = async (
  database: Database,
  workspaceID: string,
  input: PublishableContentInput
): Promise<void> => {
  const revision = await loadRecordedSchema(database, workspaceID, input, 409);

  if (!revision) return;

  const { fields } = revision.definition;
  const issues: ContentSchemaIssue[] = getFieldProblems(
    fields,
    getEntryFieldStates(input.document)
  ).map((problem) => ({
    code: "not_publishable",
    message: problem.message,
    path: ["content"],
    fieldID: problem.fieldID
  }));

  if (issues.length === 0 && isShortLinkSchema(fields)) {
    issues.push(...(await getShortLinkIssues(database, workspaceID, input, fields)));
  }

  if (issues.length) throw contentSchemaInvalidError(input, issues, 409);
};

export { assertPublishableContent };
