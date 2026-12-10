import {
  broadcastToSockets,
  canonicalJsonString,
  isMediaInfoMessage,
  type MediaInfoMessage,
  parseJson,
} from "@fuguo-api/shared";

export const MEDIA_KEY = "media";

export const MAX_MEDIA_INFO_LENGTH_CHARS = 65536;

export type NowPlayingStorage = {
  get: (key: string) => Promise<string | undefined>;
  put: (key: string, value: string) => Promise<void>;
};

export type MediaSocket = {
  send: (data: string) => void;
};

const parseMediaInfo = (raw: string | undefined): MediaInfoMessage | null => {
  if (raw === undefined) {
    return null;
  }
  const parsed = parseJson(raw);
  if (!parsed.ok) {
    return null;
  }
  return isMediaInfoMessage(parsed.value) ? parsed.value : null;
};

export const isSameMediaInfo = (
  previous: MediaInfoMessage | null,
  next: MediaInfoMessage,
): boolean =>
  previous !== null &&
  canonicalJsonString(previous) === canonicalJsonString(next);

export class NowPlayingCore {
  private readonly _storage: NowPlayingStorage;
  private readonly _getViewers: () => Iterable<MediaSocket>;

  constructor(
    storage: NowPlayingStorage,
    getViewers: () => Iterable<MediaSocket>,
  ) {
    this._storage = storage;
    this._getViewers = getViewers;
  }

  async sendLatest(socket: MediaSocket): Promise<void> {
    try {
      const media = await this._storage.get(MEDIA_KEY);
      if (media === undefined) {
        return;
      }
      if (parseMediaInfo(media) === null) {
        console.warn("stored mediaInfo is invalid; skipping snapshot");
        return;
      }
      socket.send(media);
    } catch (error) {
      console.error(error);
    }
  }

  async publish(raw: string): Promise<void> {
    if (raw.length > MAX_MEDIA_INFO_LENGTH_CHARS) {
      return;
    }
    const next = parseMediaInfo(raw);
    if (next === null) {
      return;
    }
    const previous = parseMediaInfo(await this._storage.get(MEDIA_KEY));
    if (isSameMediaInfo(previous, next)) {
      return;
    }
    await this._storage.put(MEDIA_KEY, raw);
    broadcastToSockets(this._getViewers(), raw);
  }
}
