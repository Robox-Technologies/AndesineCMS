import type { SessionData } from "#backend/lib/policy";
import { Auth } from "#backend/services/auth";
import { beginWorkspaceDeletion } from "./begin-deletion";
import { cancelWorkspaceDeletion } from "./cancel-deletion";
import { deleteWorkspace } from "./delete";

interface DestroyWorkspaceResult {
  entryIDs: string[];
  workspaceID: string | null;
}

// Invalidates sessions before the data is deleted; the deletion is cancelled when that fails.
const destroyWorkspace = async (input: { auth: SessionData }): Promise<DestroyWorkspaceResult> => {
  const { workspaceID } = input.auth;
  const { deletingAt } = await beginWorkspaceDeletion({ auth: input.auth });

  try {
    await Auth.invalidateSessionData({ workspaceID });
  } catch (error) {
    await cancelWorkspaceDeletion({ deletingAt, workspaceID });
    throw error;
  }

  const result = await deleteWorkspace({ auth: input.auth });

  return result;
};

export { destroyWorkspace };
