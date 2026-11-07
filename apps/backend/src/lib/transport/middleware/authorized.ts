import { Auth } from "#backend/services/auth";
import {
  assertAuthorizationRequirements,
  assertPublishableKeyAccess,
  type SessionData
} from "#backend/lib/policy";
import { ORPCError } from "@orpc/server";
import { base } from "../orpc";
import { setErrorResponseHeaders } from "../error";
import { enforceRateLimit, getAPIRateLimit } from "#backend/lib/security";

const authorized = base.middleware(async ({ procedure, context, next }) => {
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

  try {
    return await next({ context: { auth: sessionData } });
  } catch (error) {
    setErrorResponseHeaders(error, context.resHeaders);
    throw error;
  }
});
export { authorized };
export type { SessionData };
