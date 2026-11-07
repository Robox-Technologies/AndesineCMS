import {
  ASSET_PROCESS_JOB_NAME,
  PROFILE_IMAGE_JOB_NAME,
  type AssetProcessJobData,
  type ProfileImageJobData
} from "@andesine/server/queue";
import { backgroundQueue } from "./client";

const enqueueAssetProcessing = async (data: AssetProcessJobData): Promise<void> => {
  await backgroundQueue.add(ASSET_PROCESS_JOB_NAME, data, {
    jobId: `asset-${data.assetID}`,
    removeOnComplete: true,
    removeOnFail: true
  });
};

const enqueueProfileImageProcessing = async (data: ProfileImageJobData): Promise<void> => {
  await backgroundQueue.add(PROFILE_IMAGE_JOB_NAME, data, {
    jobId: `profile-image-${data.assetID}`,
    removeOnComplete: true,
    removeOnFail: true
  });
};

export { enqueueAssetProcessing, enqueueProfileImageProcessing };
