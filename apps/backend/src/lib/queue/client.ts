import { BACKGROUND_JOB_OPTIONS, BACKGROUND_QUEUE_NAME } from "@andesine/server/queue";
import { config } from "#backend/lib/config";
import { Queue, createNodeRedisClient } from "bullmq";
import { createClient } from "redis";

const queueRedisClient = createClient({ url: config.QUEUE_REDIS_URL });

queueRedisClient.on("error", (error) => {
  console.error("Background job Redis client error", { error });
});
// BullMQ can't recover when its first connection attempt fails, e.g. before Redis starts.
await queueRedisClient.connect();

const queueRedisConnection = createNodeRedisClient(queueRedisClient);
const backgroundQueue = new Queue(BACKGROUND_QUEUE_NAME, {
  connection: queueRedisConnection,
  defaultJobOptions: BACKGROUND_JOB_OPTIONS,
  skipWaitingForReady: true
});
const closeQueues = async (): Promise<void> => {
  await backgroundQueue.close();

  if (queueRedisClient.isOpen) {
    await queueRedisConnection.quit();
  }
};

backgroundQueue.on("error", (error) => {
  console.error("Background queue error", { error });
});

export { closeQueues, backgroundQueue };
