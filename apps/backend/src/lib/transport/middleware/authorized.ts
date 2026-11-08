import { Auth } from "#backend/services/auth";
import {
  assertAuthorizationRequirements,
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
