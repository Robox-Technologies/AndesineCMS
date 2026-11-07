import { type AuthorizationRequirements } from "../permissions/requirements";

const webhookReadRequirements = {
  session: ["read:webhooks"],
  key: ["read:webhooks"]
} satisfies AuthorizationRequirements;
const webhookManageRequirements = {
  session: ["webhooks"],
  key: ["webhooks"]
} satisfies AuthorizationRequirements;

export { webhookReadRequirements, webhookManageRequirements };
