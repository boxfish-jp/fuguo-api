import { isMediaInfoMessage, type MediaInfoMessage } from "@fuguo-api/shared";
import { isSameMediaInfo } from "./media_info";

export const MEDIA_KEY = "media";

export const AUTO_RESPONSE_REQUEST = "ping";
export const AUTO_RESPONSE_RESPONSE = "pong";

export type NowPlayingStorage = {
  get: (key: string) => Promise<string | undefined>;
  put: (key: string, value: string) => Promise<void>;
};

export type MediaSocket = {
  send: (data: string) => void;
};

export type ClosableSocket = {
  close: (code?: number, reason?: string) => void;
};

export type AutoResponseContext = {
  setWebSocketAutoResponse: (request: string, response: string) => void;
};

const SENDABLE_CLOSE_CODES: ReadonlySet<number> = new Set([
  1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011,
]);

export const isSendableCloseCode = (code: number): boolean =>
  SENDABLE_CLOSE_CODES.has(code) || (code >= 3000 && code <= 4999);

const parseMediaInfo = (raw: string | undefined): MediaInfoMessage | null => {
  if (raw === undefined) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return isMediaInfoMessage(parsed) ? parsed : null;
};

export const configureAutoResponse = (ctx: AutoResponseContext): void => {
  ctx.setWebSocketAutoResponse(AUTO_RESPONSE_REQUEST, AUTO_RESPONSE_RESPONSE);
};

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
    const media = await this._storage.get(MEDIA_KEY);
    if (media !== undefined) {
      socket.send(media);
    }
  }

  async publish(raw: string): Promise<void> {
    const next = parseMediaInfo(raw);
    if (next === null) {
      return;
    }
    const previous = parseMediaInfo(await this._storage.get(MEDIA_KEY));
    if (isSameMediaInfo(previous, next)) {
      return;
    }
    await this._storage.put(MEDIA_KEY, raw);
    for (const viewer of this._getViewers()) {
      try {
        viewer.send(raw);
      } catch (error) {
        console.error(error);
      }
    }
  }
}

export const closeSocket = (
  ws: ClosableSocket,
  code: number,
  reason: string,
): void => {
  if (isSendableCloseCode(code)) {
    ws.close(code, reason);
    return;
  }
  ws.close();
};
