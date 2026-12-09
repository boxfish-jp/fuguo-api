export type MediaKind = "anime" | "music";

export type MediaPlaybackStatus = "Playing" | "Paused" | "Stopped";

export type MediaInfoMessage = {
  type: "mediaInfo";
  kind: MediaKind;
  title: string;
  episode: string;
  progress: number;
  duration: number;
  artist: string;
  album: string;
  artworkUrl: string;
  uri: string;
  playbackStatus: MediaPlaybackStatus;
};

const isString = (value: unknown): value is string => typeof value === "string";

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isMediaKind = (value: unknown): value is MediaKind =>
  value === "anime" || value === "music";

const isPlaybackStatus = (value: unknown): value is MediaPlaybackStatus =>
  value === "Playing" || value === "Paused" || value === "Stopped";

export const isMediaInfoMessage = (
  value: unknown,
): value is MediaInfoMessage => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const message = value as Record<string, unknown>;
  return (
    message.type === "mediaInfo" &&
    isMediaKind(message.kind) &&
    isString(message.title) &&
    isString(message.episode) &&
    isFiniteNumber(message.progress) &&
    isFiniteNumber(message.duration) &&
    isString(message.artist) &&
    isString(message.album) &&
    isString(message.artworkUrl) &&
    isString(message.uri) &&
    isPlaybackStatus(message.playbackStatus)
  );
};

const sortValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, entry]) => [key, sortValue(entry)]);
  return Object.fromEntries(entries);
};

export const canonicalMediaInfo = (message: MediaInfoMessage): string =>
  JSON.stringify(sortValue(message));

export const isSameMediaInfo = (
  previous: MediaInfoMessage | null,
  next: MediaInfoMessage,
): boolean =>
  previous !== null &&
  canonicalMediaInfo(previous) === canonicalMediaInfo(next);
