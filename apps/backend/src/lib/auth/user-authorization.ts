import { memberships, roles, users, workspaces } from "@andesine/server/database";
import { db, redis } from "#backend/lib/adapters";
import {
  toMembershipID,
  toRoleID,
  toUserID,
  toUUID,
  toWorkspaceID
} from "@andesine/contracts/primitives";
import { getUserSessionCacheKey, parseSessionData, type SessionData } from "#backend/lib/policy";
import { and, eq, isNull } from "drizzle-orm";
import { ORPCError } from "@orpc/server";

interface UserAuthorizationInput {
  userID: string;
  headers: Headers;
  requireWorkspace?: boolean;
}

const SESSION_TTL = 300;
const tryResolveUUID = (id: string | undefined | null) => {
  if (!id) return null;
  try {
    return toUUID(id);
  } catch {
    return null;
  }
};
/** The signed-in user's authorization in the selected (or current) workspace. */
const resolveUserAuthorization = async (input: UserAuthorizationInput): Promise<SessionData> => {
  const userID = toUUID(input.userID);
  const [user] = await db.select().from(users).where(eq(users.id, userID));

  if (!user || user.deletingAt) throw new ORPCError("UNAUTHORIZED");

  if (input.requireWorkspace === false) {
    return {
      id: `session:user:${userID}:no-workspace`,
      type: "session",
      workspaceID: "",
      session: {
        userID: toUserID(userID),
        memberID: "",
        roleID: "",
        permissions: [],
        admin: false
      }
    };
  }

  const requestedWorkspaceID = input.headers.get("x-workspace-id");
  const workspaceID = tryResolveUUID(requestedWorkspaceID) || user.currentWorkspaceID || null;

  if (!workspaceID) throw new ORPCError("UNAUTHORIZED");

  const cacheKey = getUserSessionCacheKey(userID, workspaceID);
  const cached = await redis.get(cacheKey);

  if (cached) {
    const cachedData = parseSessionData(cached);

    if (cachedData) return cachedData;

    await redis.del(cacheKey);
  }

  const [row] = await db
    .select({
      workspaceID: workspaces.id,
      memberID: memberships.id,
      roleID: roles.id,
      permissions: roles.permissions,
      baseRole: roles.baseRole
    })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceID))
    .innerJoin(roles, eq(roles.id, memberships.roleID))
    .where(
      and(
        eq(memberships.userID, userID),
        eq(memberships.workspaceID, workspaceID),
        isNull(workspaces.deletingAt)
      )
    );

  if (!row) throw new ORPCError("UNAUTHORIZED");

  const data: SessionData = {
    id: cacheKey,
    type: "session",
    workspaceID: toWorkspaceID(row.workspaceID),
    session: {
      userID: toUserID(userID),
      memberID: toMembershipID(row.memberID),
      roleID: toRoleID(row.roleID),
      permissions: row.permissions,
      admin: row.baseRole === "admin"
    }
  };

  await redis.set(cacheKey, JSON.stringify(data), { EX: SESSION_TTL });

  return data;
};
export { resolveUserAuthorization };
