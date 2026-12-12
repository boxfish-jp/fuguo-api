import { isMediaInfoMessage, type MediaInfoMessage } from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import { isSameMediaInfo } from "../src/now_playing_core";

const validMessage: MediaInfoMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progressSeconds: 123,
  durationSeconds: 1440,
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

  it("追加フィールドがあっても通す", () => {
    expect(isMediaInfoMessage({ ...validMessage, extra: "x" })).toBe(true);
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
    [
      "progressSecondsが数値でない",
      { ...validMessage, progressSeconds: "123" },
    ],
    ["progressSecondsがNaN", { ...validMessage, progressSeconds: Number.NaN }],
    [
      "durationSecondsが無限大",
      { ...validMessage, durationSeconds: Number.POSITIVE_INFINITY },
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
        durationSeconds: validMessage.durationSeconds,
        progressSeconds: validMessage.progressSeconds,
        episode: validMessage.episode,
        title: validMessage.title,
        kind: validMessage.kind,
        type: validMessage.type,
      }),
    ).toBe(true);
  });

  it("progressSecondsが変わればfalseを返す", () => {
    expect(
      isSameMediaInfo(validMessage, { ...validMessage, progressSeconds: 124 }),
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
