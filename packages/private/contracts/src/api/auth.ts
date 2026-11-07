import { permissionType } from "../entities/roles";
import { keyPermissionType } from "../entities/keys";
import { userProfileType } from "../entities/users";
import { workspaceType } from "../entities/workspaces";
import { id } from "../primitives/id";
import * as z from "zod";
import { baseContract, sessionContract } from "./base";

const identityType = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("key"),
    keyID: id(),
    workspaceID: id(),
    permissions: z.array(keyPermissionType).describe("Permissions of the API key")
  }),
  z.object({
    type: z.literal("session"),
    user: userProfileType
  })
]);
const accountContract = sessionContract.meta({ requireWorkspace: false });
const authContract = baseContract.router({
  listSoleAdminWorkspaces: accountContract
    .input(z.object({ userID: id().describe("ID of the signed-in account") }))
    .output(z.array(workspaceType.pick({ id: true, name: true }))),
  deleteAccount: accountContract
    .input(z.object({ userID: id().describe("ID of the account to delete") }))
    .output(z.void()),
  getIdentity: baseContract
    .route({
      method: "GET",
      path: "/identity",
      summary: "Get credential identity",
      description:
        "Returns the signed-in user for browser credentials, or the key and workspace IDs and the permissions of an API key. Does not require a workspace selection.",
      tags: ["auth"]
    })
    .meta({
      required: { session: true, key: true },
      requireWorkspace: false
    })
    .output(identityType),
  session: baseContract
    .route({
      method: "GET",
      path: "/session"
    })
    .meta({
      required: {
        session: true
      }
    })
    .output(
      z.object({
        workspaceID: id(),
        memberID: id(),
        userID: id(),
        roleID: id(),
        permissions: z.array(permissionType),
        admin: z.boolean()
      })
    )
});

export { authContract, identityType };
