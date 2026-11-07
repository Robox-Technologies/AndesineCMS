import { emitMembershipEvent, emitWorkspaceStateEvent } from "#backend/events";
import { getUserAuthorization } from "#backend/lib/policy";
import { Auth } from "#backend/services/auth";
import { Workspaces } from "#backend/services/workspaces";
import { authorized } from "#backend/lib/transport";
import { assertExpectedUser } from "#backend/lib/auth/expected-user";
import { api } from "./implement";

const handlers = api.auth;
const authorizedHandlers = handlers.use(authorized);
const authRouter = handlers.router({
  listSoleAdminWorkspaces: authorizedHandlers.listSoleAdminWorkspaces.handler(
    ({ context, input }) => {
      assertExpectedUser(context.auth.session!.userID, input.userID);
      context.resHeaders?.set("Cache-Control", "private, no-store");

      return Workspaces.listSoleAdmin({ userID: input.userID });
    }
  ),
  deleteAccount: authorizedHandlers.deleteAccount.handler(async ({ context, input }) => {
    const { workspaceSessions, remainingMemberships } = await Auth.prepareAccountDeletion({
      headers: context.reqHeaders!,
      userID: input.userID
    });
    const deletions = await Promise.allSettled(
      workspaceSessions.map(async (workspaceSession) => {
        const { entryIDs } = await Workspaces.destroy({ auth: workspaceSession });

        emitWorkspaceStateEvent(workspaceSession.workspaceID, {
          action: "workspace:delete",
          memberID: getUserAuthorization(workspaceSession)?.memberID,
          data: { id: workspaceSession.workspaceID, entryIDs }
        });
      })
    );
    const failedDeletion = deletions.find((deletion) => deletion.status === "rejected");

    if (failedDeletion) throw failedDeletion.reason;

    await Auth.deleteUser({ userID: input.userID });

    for (const { workspaceID, memberID } of remainingMemberships) {
      emitMembershipEvent(workspaceID, {
        action: "membership:remove",
        memberID,
        data: { id: memberID }
      });
    }
  }),
  getIdentity: authorizedHandlers.getIdentity.handler(({ context }) => {
    context.resHeaders?.set("Cache-Control", "private, no-store");

    return Auth.getIdentity({ auth: context.auth });
  }),
  session: authorizedHandlers.session.handler(({ context }) => {
    return {
      workspaceID: context.auth.workspaceID,
      memberID: context.auth.session!.memberID,
      userID: context.auth.session!.userID,
      roleID: context.auth.session!.roleID,
      permissions: context.auth.session!.permissions,
      admin: context.auth.session?.admin === true
    };
  })
});

export { authRouter };
