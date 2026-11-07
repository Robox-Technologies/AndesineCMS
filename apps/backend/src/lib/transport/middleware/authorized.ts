import { Auth } from "#backend/services/auth";
import {
  assertAuthorizationRequirements,
  assertPublishableKeyAccess,
  type SessionData
} from "#backend/lib/policy";
import { ORPCError } from "@orpc/server";
import { base } from "../orpc";
import { isPublicAPI } from "@andesine/contracts/api/base";
import { setErrorResponseHeaders } from "../error";
import { enforceRateLimit, getAPIRateLimit } from "#backend/lib/security";
type Procedure = Parameters<Parameters<typeof base.middleware>[0]>[0]["procedure"];

const aiRateLimits = {
  answer: { scope: "ask-ai", message: "Too many Ask AI requests. Try again later." },
  semanticSearch: {
    scope: "semantic-search",
    message: "Too many semantic search requests. Try again later."
  }
} as const;

// Validates the input here, as oRPC validates it after this middleware.
const getAIUsage = async (procedure: Procedure, input: unknown) => {
  const { meta, inputSchema } = procedure["~orpc"];

  if (!meta.aiUsage?.when || !inputSchema) return meta.aiUsage;

  const result = await inputSchema["~standard"].validate(input);

  if (result.issues || !meta.aiUsage.when(result.value as never)) return;

  return meta.aiUsage;
};

const authorized = base.middleware(async ({ procedure, context, next }, input) => {
  const meta = procedure["~orpc"].meta;
  const sessionData = await Auth.getSessionData({
    headers: context.reqHeaders!,
    requireWorkspace: meta.requireWorkspace !== false
  });

  if (sessionData.extension && !sessionData.extension.active && !meta.inactiveExtensions) {
    throw new ORPCError("FORBIDDEN", {
      message: "The extension is disabled or uninstalled",
      data: { hints: ["Read the extension's state with GET /extensions/self."] }
    });
  }

  if (sessionData.type === "oauth" && !isPublicAPI(meta)) {
    throw new ORPCError("FORBIDDEN", {
      message: "OAuth credentials can only access public API operations",
      data: { hints: ["Use the Andesine app for this browser-only operation."] }
    });
  }

  assertPublishableKeyAccess(
    sessionData,
    meta.publishable === true,
    context.reqHeaders?.get("origin")
  );
  assertAuthorizationRequirements(sessionData, meta.required);
  await enforceRateLimit({
    scope: "api",
    key: sessionData.id,
    limit: getAPIRateLimit("api"),
    message: "Too many requests. Try again later.",
    headers: context.resHeaders
  });

  const aiUsage = await getAIUsage(procedure, input);

  if (aiUsage) {
    await enforceRateLimit({
      ...aiRateLimits[aiUsage.kind],
      key: sessionData.id,
      limit: getAPIRateLimit(aiUsage.kind),
      headers: context.resHeaders
    });
  }

  try {
    return await next({ context: { auth: sessionData } });
  } catch (error) {
    setErrorResponseHeaders(error, context.resHeaders);
    throw error;
  }
});
export { authorized };
export type { SessionData };
