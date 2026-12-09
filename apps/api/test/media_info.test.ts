import { isMediaInfoMessage, type MediaInfoMessage } from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import {
  canonicalMediaInfoString,
  isSameMediaInfo,
} from "../src/canonical_media_info";

const validMessage: MediaInfoMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progress: 123,
  duration: 1440,
  artist: "",
  album: "",
  artworkUrl: "https://example.com/artwork.png",
  uri: "https://example.com/watch/3",
  playbackStatus: "Playing",
};

describe("isMediaInfoMessage", () => {
  it("全フィールドが正しいメッセージを通す", () => {
    expect(isMediaInfoMessage(validMessage)).toBe(true);
  });

  it("musicのメッセージを通す", () => {
    expect(
      isMediaInfoMessage({
        ...validMessage,
        kind: "music",
        artist: "アーティスト",
        album: "アルバム",
      }),
    ).toBe(true);
  });

  it.each([
    ["null", null],
    ["配列", []],
    ["typeが違う", { ...validMessage, type: "other" }],
    ["kindが違う", { ...validMessage, kind: "movie" }],
    ["titleが文字列でない", { ...validMessage, title: 1 }],
    ["episodeが欠落", { ...validMessage, episode: undefined }],
    ["progressが数値でない", { ...validMessage, progress: "123" }],
    ["progressがNaN", { ...validMessage, progress: Number.NaN }],
    [
      "durationが無限大",
      { ...validMessage, duration: Number.POSITIVE_INFINITY },
    ],
    ["artistが文字列でない", { ...validMessage, artist: null }],
    ["albumが文字列でない", { ...validMessage, album: 1 }],
    ["artworkUrlが文字列でない", { ...validMessage, artworkUrl: false }],
    ["uriが文字列でない", { ...validMessage, uri: 1 }],
    ["playbackStatusが違う", { ...validMessage, playbackStatus: "Buffering" }],
  ])("%sメッセージを弾く", (_name, value) => {
    expect(isMediaInfoMessage(value)).toBe(false);
  });
});

describe("canonicalMediaInfoString", () => {
  it("キーの順序が違っても同じ文字列を返す", () => {
    const reordered = {
      playbackStatus: validMessage.playbackStatus,
      uri: validMessage.uri,
      artworkUrl: validMessage.artworkUrl,
      album: validMessage.album,
      artist: validMessage.artist,
      duration: validMessage.duration,
      progress: validMessage.progress,
      episode: validMessage.episode,
      title: validMessage.title,
      kind: validMessage.kind,
      type: validMessage.type,
    };

    expect(canonicalMediaInfoString(reordered)).toBe(
      canonicalMediaInfoString(validMessage),
    );
  });
});

describe("isSameMediaInfo", () => {
  it("同じメッセージならtrueを返す", () => {
    expect(isSameMediaInfo(validMessage, { ...validMessage })).toBe(true);
  });

  it("キーの順序が違っても同じメッセージならtrueを返す", () => {
    expect(
      isSameMediaInfo(validMessage, {
        playbackStatus: validMessage.playbackStatus,
        uri: validMessage.uri,
        artworkUrl: validMessage.artworkUrl,
        album: validMessage.album,
        artist: validMessage.artist,
        duration: validMessage.duration,
        progress: validMessage.progress,
        episode: validMessage.episode,
        title: validMessage.title,
        kind: validMessage.kind,
        type: validMessage.type,
      }),
    ).toBe(true);
  });

  it("progressが変わればfalseを返す", () => {
    expect(
      isSameMediaInfo(validMessage, { ...validMessage, progress: 124 }),
    ).toBe(false);
  });

  it("titleが変わればfalseを返す", () => {
    expect(
      isSameMediaInfo(validMessage, { ...validMessage, title: "別のアニメ" }),
    ).toBe(false);
  });

  it("playbackStatusが変わればfalseを返す", () => {
    expect(
      isSameMediaInfo(validMessage, {
        ...validMessage,
        playbackStatus: "Paused",
      }),
    ).toBe(false);
  });

  it("前回値が無ければfalseを返す", () => {
    expect(isSameMediaInfo(null, validMessage)).toBe(false);
  });
});
