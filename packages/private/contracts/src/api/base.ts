import { type AuthorizationRequirements } from "../permissions/requirements";
import { oc } from "@orpc/contract";
import { commonErrors } from "./errors";

interface ORPCMeta {
  example?: Record<string, unknown>;
  requireWorkspace?: boolean;
  required?: AuthorizationRequirements;
  /** A repeated request with the same Idempotency-Key header returns the first result. */
  idempotent?: boolean;
}

const isPublicAPI = (meta: ORPCMeta): boolean => {
  return Boolean(meta.required && meta.required !== true && meta.required.key);
};

const baseContract = oc.$meta<ORPCMeta>({}).errors(commonErrors);
const authenticatedContract = baseContract.meta({ required: true });
const sessionContract = baseContract.meta({ required: { session: true } });

export {
  authenticatedContract,
  baseContract,
  sessionContract,
  isPublicAPI
};
export type { ORPCMeta };
