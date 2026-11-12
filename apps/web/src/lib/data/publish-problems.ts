interface PublishProblemsError {
  code: "CONTENT_SCHEMA_INVALID";
  data?: { entryID?: string; issues?: Array<{ code: string; message: string }> };
}

/**
 * What an editor has to fix before an entry can be published, e.g. "Body: add content", from a
 * CONTENT_SCHEMA_INVALID error; undefined for other errors.
 */
const getPublishProblemsMessage = (
  error: unknown,
  getEntryName?: (entryID: string) => string | undefined
): string | undefined => {
  const isProblemsError =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "CONTENT_SCHEMA_INVALID";

  if (!isProblemsError) return undefined;

  const { data } = error as PublishProblemsError;
  const messages = [...new Set(data?.issues?.map(({ message }) => message) ?? [])];
  const name = data?.entryID ? getEntryName?.(data.entryID) : undefined;

  if (!messages.length) return undefined;

  return `Can't publish${name ? ` "${name}"` : ""}: ${messages.join("; ")}.`;
};

export { getPublishProblemsMessage };
