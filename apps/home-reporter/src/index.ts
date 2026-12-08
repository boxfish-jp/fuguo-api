import { SERVER_STATUS_KEY, STREAMING_URL_KEYS } from "./kv_keys";
import { readLivePublisherConfig, startLivePublishing } from "./live_publisher";
import { readLivenessConfig, startLivenessRecording } from "./liveness";
import {
  readStreamingUrlsConfig,
  startStreamingUrlsRecording,
} from "./streaming_urls";

const livenessConfig = readLivenessConfig(process.env);
const streamingUrlsConfig = readStreamingUrlsConfig(process.env);
const liveConfig = readLivePublisherConfig(process.env);

const stopLiveness = startLivenessRecording(livenessConfig);
const stopStreamingUrls = startStreamingUrlsRecording(streamingUrlsConfig);
const stopLive = liveConfig === null ? null : startLivePublishing(liveConfig);

const shutdown = (): void => {
  stopLiveness();
  stopStreamingUrls();
  stopLive?.();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.info(
  `liveness recording started: key=${SERVER_STATUS_KEY} intervalMs=${livenessConfig.intervalMs} ttlSeconds=${livenessConfig.ttlSeconds}`,
);
console.info(
  `streaming urls recording started: keys=${STREAMING_URL_KEYS.niconico},${STREAMING_URL_KEYS.youtube} hubUrl=${streamingUrlsConfig.hubUrl}`,
);
if (liveConfig === null) {
  console.info(
    "live publishing disabled: FUGUO_API_BASE_URL and LIVE_UPDATE_SECRET are required",
  );
} else {
  console.info(
    `live publishing started: apiBaseUrl=${liveConfig.apiBaseUrl} hubUrl=${liveConfig.hubUrl}`,
  );
}
