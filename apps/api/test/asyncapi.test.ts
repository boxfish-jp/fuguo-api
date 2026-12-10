import {
  AUTO_RESPONSE_REQUEST,
  AUTO_RESPONSE_RESPONSE,
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
  isMediaInfoMessage,
  type MediaInfoMessage,
  NOW_PLAYING_UPSTREAM_PATH,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import app from "../src/app";
import { MAX_MEDIA_INFO_LENGTH_CHARS } from "../src/now_playing_core";

type AsyncApiMessage = {
  payload?: { type?: string; enum?: string[] };
};

type AsyncApiDocument = {
  asyncapi: string;
  servers: Record<
    string,
    {
      host: string;
      protocol: string;
      variables?: Record<string, { default?: string }>;
      description?: string;
    }
  >;
  channels: Record<
    string,
    {
      address: string;
      description?: string;
      messages: Record<string, AsyncApiMessage>;
      "x-maxMessageLengthChars"?: number;
    }
  >;
  operations: Record<
    string,
    {
      action: string;
      channel: { $ref: string };
      messages?: Array<{ $ref: string }>;
      reply?: { messages?: Array<{ $ref: string }> };
      security?: Array<Record<string, string[]>>;
    }
  >;
  components: {
    schemas: Record<
      string,
      {
        required: string[];
        properties: Record<
          string,
          { type: string; enum?: string[]; const?: string }
        >;
        additionalProperties: boolean;
      }
    >;
    securitySchemes: Record<
      string,
      { type?: string; in?: string; name?: string; description: string }
    >;
  };
};

const mediaInfoFields = [
  "album",
  "artist",
  "artworkUrl",
  "duration",
  "episode",
  "kind",
  "playbackStatus",
  "progress",
  "title",
  "type",
  "uri",
];

const validMessage: MediaInfoMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "title",
  episode: "3",
  progress: 123,
  duration: 1440,
  artist: "artist",
  album: "album",
  artworkUrl: "https://example.com/artwork.png",
  uri: "https://example.com/media",
  playbackStatus: "Playing",
};

const fetchDocument = async (): Promise<AsyncApiDocument> => {
  const response = await app.request("/asyncapi.json");
  expect(response.status).toBe(200);
  return (await response.json()) as AsyncApiDocument;
};

describe("GET /asyncapi.json", () => {
  it("AsyncAPIドキュメントを返す", async () => {
    const document = await fetchDocument();

    expect(document.asyncapi).toBe("3.0.0");
  });

  it("サーバのhost変数が定義されprotocolと接続方法が一致する", async () => {
    const document = await fetchDocument();

    expect(document.servers.wssApi.host).toBe("{host}");
    expect(document.servers.wssApi.protocol).toBe("wss");
    expect(document.servers.wssApi.variables?.host?.default).toBeTruthy();
    expect(document.servers.wsApi.protocol).toBe("ws");
    expect(document.servers.wsApi.variables?.host?.default).toBeTruthy();
  });

  it("チャンネルのアドレスが共有のパス定数と一致する", async () => {
    const document = await fetchDocument();

    expect(document.channels.nowPlaying.address).toBe(NOW_PLAYING_WS_PATH);
    expect(document.channels.nowPlayingUpstream.address).toBe(
      NOW_PLAYING_UPSTREAM_PATH,
    );
  });

  it("operationの視点がサーバで購読側へ送りhome-reporterから受け取る", async () => {
    const document = await fetchDocument();

    expect(document.operations.sendMediaInfoToSubscribers.action).toBe("send");
    expect(document.operations.sendMediaInfoToSubscribers.messages).toEqual([
      { $ref: "#/channels/nowPlaying/messages/mediaInfo" },
    ]);
    expect(document.operations.receiveMediaInfoFromHomeReporter.action).toBe(
      "receive",
    );
    expect(
      document.operations.receiveMediaInfoFromHomeReporter.messages,
    ).toEqual([{ $ref: "#/channels/nowPlayingUpstream/messages/mediaInfo" }]);
  });

  it("pingへの自動応答が購読側とhome-reporterからの接続の両方にある", async () => {
    const document = await fetchDocument();

    expect(document.operations.replyPongToSubscriberPing.action).toBe(
      "receive",
    );
    expect(document.operations.replyPongToSubscriberPing.messages).toEqual([
      { $ref: "#/channels/nowPlaying/messages/ping" },
    ]);
    expect(
      document.operations.replyPongToSubscriberPing.reply?.messages,
    ).toEqual([{ $ref: "#/channels/nowPlaying/messages/pong" }]);
    expect(document.operations.replyPongToUpstreamPing.reply?.messages).toEqual(
      [{ $ref: "#/channels/nowPlayingUpstream/messages/pong" }],
    );
    expect(document.channels.nowPlaying.messages.pong.payload?.enum).toEqual([
      AUTO_RESPONSE_RESPONSE,
    ]);
    expect(document.channels.nowPlaying.messages.ping.payload?.enum).toEqual([
      AUTO_RESPONSE_REQUEST,
    ]);
  });

  it("MediaInfoMessageのスキーマが共有の定義と一致する", async () => {
    const document = await fetchDocument();
    const schema = document.components.schemas.MediaInfoMessage;

    expect(Object.keys(schema.properties).sort()).toEqual(mediaInfoFields);
    expect([...schema.required].sort()).toEqual(mediaInfoFields);
    expect(schema.properties.type.const).toBe("mediaInfo");
    expect(schema.properties.kind.enum).toEqual(["anime", "music"]);
    expect(schema.properties.playbackStatus.enum).toEqual([
      "Playing",
      "Paused",
      "Stopped",
    ]);
    expect(schema.properties.progress.type).toBe("number");
    expect(schema.properties.duration.type).toBe("number");
    for (const field of [
      "type",
      "kind",
      "title",
      "episode",
      "artist",
      "album",
      "artworkUrl",
      "uri",
      "playbackStatus",
    ]) {
      expect(schema.properties[field].type, field).toBe("string");
    }
    expect(schema.additionalProperties).toBe(true);
  });

  it("必須フィールドを欠いたメッセージをガードが拒否しスキーマのrequiredと一致する", async () => {
    const document = await fetchDocument();
    const schema = document.components.schemas.MediaInfoMessage;

    for (const field of mediaInfoFields) {
      const broken: Record<string, unknown> = { ...validMessage };
      delete broken[field];
      expect(isMediaInfoMessage(broken), field).toBe(false);
      expect(schema.required, field).toContain(field);
    }
    expect(isMediaInfoMessage(validMessage)).toBe(true);
  });

  it("enumの候補値はガードが受理するものだけに限る", async () => {
    const document = await fetchDocument();
    const schema = document.components.schemas.MediaInfoMessage;
    const probes = {
      type: ["mediaInfo", "mediainfo", "MediaInfo", "other"],
      kind: ["anime", "music", "video", "book"],
      playbackStatus: ["Playing", "Paused", "Stopped", "playing", "Ended"],
    } as const;

    const acceptedType = probes.type.filter((candidate) =>
      isMediaInfoMessage({ ...validMessage, type: candidate }),
    );
    expect(schema.properties.type.const, "type").toBe(acceptedType[0]);
    for (const field of ["kind", "playbackStatus"] as const) {
      const accepted = probes[field].filter((candidate) =>
        isMediaInfoMessage({ ...validMessage, [field]: candidate }),
      );
      expect(schema.properties[field].enum, field).toEqual(accepted);
    }
  });

  it("フィールドの型が違うメッセージをガードが拒否する", () => {
    const wrongTypes: Array<[string, unknown]> = [
      ["type", 1],
      ["kind", 2],
      ["title", 3],
      ["episode", 4],
      ["progress", "123"],
      ["progress", Number.NaN],
      ["duration", Number.POSITIVE_INFINITY],
      ["artist", null],
      ["album", false],
      ["artworkUrl", []],
      ["uri", {}],
      ["playbackStatus", 0],
    ];

    for (const [field, value] of wrongTypes) {
      expect(
        isMediaInfoMessage({ ...validMessage, [field]: value }),
        field,
      ).toBe(false);
    }
  });

  it("snapshotは保存値が不正な場合は送らないと書く", async () => {
    const document = await fetchDocument();

    expect(document.channels.nowPlaying.description).toContain(
      "保存値が mediaInfo として不正な場合は何も送られない",
    );
  });

  it("home-reporterからの送信の最大長が実装の上限と一致する", async () => {
    const document = await fetchDocument();

    expect(
      document.channels.nowPlayingUpstream["x-maxMessageLengthChars"],
    ).toBe(MAX_MEDIA_INFO_LENGTH_CHARS);
  });

  it("署名スキームがヘッダ名・書式・許容ずれ・401を書く", async () => {
    const document = await fetchDocument();
    const description =
      document.components.securitySchemes.homeReporterSignature.description;

    expect(description).toContain(HOME_REPORTER_TIMESTAMP_HEADER);
    expect(description).toContain(HOME_REPORTER_SIGNATURE_HEADER);
    expect(description).toContain("SHA-256");
    expect(description).toContain("60秒");
    expect(description).toContain("401");
    expect(
      document.components.securitySchemes.homeReporterTimestamp,
    ).toMatchObject({
      type: "apiKey",
      in: "header",
      name: HOME_REPORTER_TIMESTAMP_HEADER,
    });
    expect(
      document.components.securitySchemes.homeReporterSignature,
    ).toMatchObject({
      type: "apiKey",
      in: "header",
      name: HOME_REPORTER_SIGNATURE_HEADER,
    });
    expect(
      document.operations.receiveMediaInfoFromHomeReporter.security,
    ).toEqual([{ homeReporterTimestamp: [], homeReporterSignature: [] }]);
    expect(document.operations.replyPongToUpstreamPing.security).toEqual([
      { homeReporterTimestamp: [], homeReporterSignature: [] },
    ]);
    expect(document.channels.nowPlayingUpstream.description).toContain("401");
  });
});
