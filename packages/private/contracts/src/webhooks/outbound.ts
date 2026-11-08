import * as z from "zod";
import { webhookConfigurationType } from "../api/schemas/webhooks";
import { webhookEventNames } from "./catalog-definitions";
import { uniqueItems, webhookEventType } from "./events";

// What the webhook engine records and delivers: the HTTP webhook events.
type OutboundEvent = z.infer<typeof outboundEventType>;
type OutboundEventName = OutboundEvent["type"];
type OutboundConfiguration = z.infer<typeof outboundConfigurationType>;

const outboundEventNameType = z.enum(webhookEventNames);
const outboundEventType = webhookEventType;
/** Stored endpoint configuration. */
const outboundConfigurationType = webhookConfigurationType.extend({
  eventTypes: z
    .array(outboundEventNameType)
    .min(1)
    .max(outboundEventNameType.options.length)
    .refine(uniqueItems, "Event types must be unique")
});

export { outboundEventNameType, outboundEventType, outboundConfigurationType };
export type { OutboundConfiguration, OutboundEvent, OutboundEventName };
