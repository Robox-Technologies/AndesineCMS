import type { DefaultJobOptions } from "bullmq";

// The queue kept the name it had when it only held search indexing jobs, so queued jobs survive.
const BACKGROUND_QUEUE_NAME = "search-indexing";
const BACKGROUND_JOB_OPTIONS = {
  attempts: 5,
  backoff: {
    type: "exponential",
    delay: 1000
  },
  removeOnComplete: {
    age: 24 * 60 * 60,
    count: 1000
  },
  removeOnFail: {
    age: 7 * 24 * 60 * 60,
    count: 5000
  }
} satisfies DefaultJobOptions;

export { BACKGROUND_JOB_OPTIONS, BACKGROUND_QUEUE_NAME };
