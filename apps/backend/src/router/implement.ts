import { createAPIContract } from "@andesine/contracts/api";
import { getMaxAssetUploadBytes } from "@andesine/server/assets/config";
import { config } from "#backend/lib/config";
import type { ORPCContext } from "#backend/lib/transport/orpc";
import { implement } from "@orpc/server";

const apiContract = createAPIContract({ maxUploadBytes: getMaxAssetUploadBytes(config) });
const api = implement(apiContract).$context<ORPCContext>();

export { api, apiContract };
