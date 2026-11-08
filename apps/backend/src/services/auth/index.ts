import { deleteUser } from "./delete-user";
import { getSessionData } from "./get-session-data";
import { prepareAccountDeletion } from "./prepare-account-deletion";
import { invalidateSessionData } from "./invalidate-session-data";

import { getIdentity } from "./get-identity";

const Auth = {
  deleteUser,
  getIdentity,
  getSessionData,
  prepareAccountDeletion,
  invalidateSessionData
};

export { Auth };
export type { SessionData } from "#backend/lib/policy";
