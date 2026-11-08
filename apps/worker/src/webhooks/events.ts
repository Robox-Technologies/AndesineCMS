interface WebhookUpdateEvent {
  action: "webhook:update";
  data: { id: string };
}

type PublishEvent = (channel: string, message: string) => Promise<unknown>;

const publishWebhookUpdate = (
  publish: PublishEvent,
  workspaceID: string,
  endpointID: string
): void => {
  const channel = `${workspaceID}:webhooks`;
  const event: WebhookUpdateEvent = { action: "webhook:update", data: { id: endpointID } };

  void publish(channel, JSON.stringify(event))
    .catch((error: unknown) => {
      console.error("Failed to publish webhook update", { endpointID, error });
    });
};

export { publishWebhookUpdate };
export type { PublishEvent };
