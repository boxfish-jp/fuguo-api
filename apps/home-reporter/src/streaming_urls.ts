import { STREAMING_URLS_PATH } from "@fuguo-api/shared";
import type { HomeReporterClient } from "./home_reporter_client";
import {
  readStreamingKitHubUrl,
  type StreamingInfoMessage,
  type StreamingSite,
  type SubscribeToStreamingInfo,
  subscribeToStreamingInfo,
} from "./streaming_kit_hub";

const STREAM_URL_BUILDERS: Record<StreamingSite, (streamId: string) => string> =
  {
    niconico: (streamId) => `https://live.nicovideo.jp/watch/${streamId}`,
    youtube: (streamId) => `https://www.youtube.com/watch?v=${streamId}`,
  };

export const streamUrlOf = (message: StreamingInfoMessage): string | null => {
  if (!message.isStreaming || !message.streamId) {
    return null;
  }
  return STREAM_URL_BUILDERS[message.site](message.streamId);
};

export type StreamingUrlsConfig = {
  client: HomeReporterClient;
  hubUrl: string;
};

export const readStreamingUrlsConfig = (
  env: NodeJS.ProcessEnv,
  client: HomeReporterClient,
): StreamingUrlsConfig => ({
  client,
  hubUrl: readStreamingKitHubUrl(env),
});

export const startStreamingUrlsRecording = (
  config: StreamingUrlsConfig,
  subscribe: SubscribeToStreamingInfo = subscribeToStreamingInfo,
): (() => void) => {
  let stopped = false;
  const sentValues: Record<StreamingSite, string | null | undefined> = {
    niconico: undefined,
    youtube: undefined,
  };
  const writeChains: Record<StreamingSite, Promise<void>> = {
    niconico: Promise.resolve(),
    youtube: Promise.resolve(),
  };

  const writeUrl = (site: StreamingSite, next: string | null): void => {
    writeChains[site] = writeChains[site]
      .then(async () => {
        if (stopped || sentValues[site] === next) {
          return;
        }
        try {
          await config.client.post(STREAMING_URLS_PATH, { site, url: next });
          sentValues[site] = next;
        } catch (error) {
          console.error(error);
        }
      })
      .catch((error) => {
        console.error(error);
      });
  };

  const handleStreamingInfo = (message: StreamingInfoMessage): void => {
    if (stopped) {
      return;
    }
    writeUrl(message.site, streamUrlOf(message));
  };

  const clearStreamingUrls = (): void => {
    if (stopped) {
      return;
    }
    writeUrl("niconico", null);
    writeUrl("youtube", null);
  };

  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = subscribe(
      config.hubUrl,
      handleStreamingInfo,
      clearStreamingUrls,
    );
  } catch (error) {
    stopped = true;
    throw error;
  }

  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    unsubscribe?.();
  };
};
