import {
  createHomeReporterClient,
  readHomeReporterApiConfig,
} from "./home_reporter_client";
import { startLivePublishing } from "./live_publisher";
import { readLivenessConfig, startLivenessRecording } from "./liveness";
import {
  readStreamingUrlsConfig,
  startStreamingUrlsRecording,
} from "./streaming_urls";

const client = createHomeReporterClient(readHomeReporterApiConfig(process.env));
const livenessConfig = readLivenessConfig(process.env, client);
const streamingUrlsConfig = readStreamingUrlsConfig(process.env, client);

const stopLiveness = startLivenessRecording(livenessConfig);
const stopStreamingUrls = startStreamingUrlsRecording(streamingUrlsConfig);
const stopLive = startLivePublishing({
  client,
  hubUrl: streamingUrlsConfig.hubUrl,
});

const shutdown = (): void => {
  stopLiveness();
  stopStreamingUrls();
  stopLive();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.info(
  `liveness recording started: apiBaseUrl=${client.apiBaseUrl} intervalMs=${livenessConfig.intervalMs} ttlSeconds=${livenessConfig.ttlSeconds}`,
);
console.info(
  `streaming urls recording started: apiBaseUrl=${client.apiBaseUrl} hubUrl=${streamingUrlsConfig.hubUrl}`,
);
console.info(
  `live publishing started: apiBaseUrl=${client.apiBaseUrl} hubUrl=${streamingUrlsConfig.hubUrl}`,
);
