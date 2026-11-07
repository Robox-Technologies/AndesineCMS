const isSessionNotFreshError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "SESSION_NOT_FRESH";

export { isSessionNotFreshError };
