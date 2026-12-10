import type { StreamingSite } from "@fuguo-api/shared";

export const SERVER_STATUS_KEY = "server_status";
export const STREAMING_URL_KEYS: Record<StreamingSite, string> = {
  niconico: "streaming_url_niconico",
  youtube: "streaming_url_youtube",
};

const KV_CACHE_TTL_SECONDS = 30;

export type CachedKvReader = Pick<KVNamespace, "get">;

export const getCachedKvValue = (
  kv: CachedKvReader,
  key: string,
): Promise<string | null> => kv.get(key, { cacheTtl: KV_CACHE_TTL_SECONDS });
