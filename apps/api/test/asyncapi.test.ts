import {
  AUTO_RESPONSE_REQUEST,
  AUTO_RESPONSE_RESPONSE,
  isMediaInfoMessage,
  type MediaInfoMessage,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import app from "../src/app";

type AsyncApiMessage = {
  payload?: { type?: string; enum?: string[] };
  examples?: Array<{ name: string; value: Record<string, unknown> }>;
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
      title?: string;
      address: string;
      description?: string;
      messages: Record<string, AsyncApiMessage>;
    }
  >;
  operations: Record<
    string,
    {
      action: string;
      summary?: string;
      channel: { $ref: string };
      messages?: Array<{ $ref: string }>;
      reply?: { messages?: Array<{ $ref: string }> };
    }
  >;
  components: {
    schemas: Record<
      string,
      {
        description?: string;
        required: string[];
        properties: Record<
          string,
          {
            type: string;
            enum?: string[];
            const?: string;
            description?: string;
          }
        >;
        additionalProperties: boolean;
      }
    >;
  };
};

const mediaInfoFields = [
  "album",
  "artist",
  "artworkUrl",
  "durationSeconds",
  "episode",
  "kind",
  "playbackStatus",
  "progressSeconds",
  "title",
  "type",
  "uri",
];

const validMessage: MediaInfoMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "title",
  episode: "3",
  progressSeconds: 123,
  durationSeconds: 1440,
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

    expect(Object.keys(document.channels)).toEqual(["nowPlaying"]);
    expect(document.channels.nowPlaying.title).toBe(
      "再生中の音楽やアニメの更新",
    );
    expect(document.channels.nowPlaying.address).toBe(NOW_PLAYING_WS_PATH);
  });

  it("securitySchemesを含まない", async () => {
    const document = await fetchDocument();

    expect("securitySchemes" in document.components).toBe(false);
  });

  it("operationの視点がサーバで再生中の音楽やアニメの更新を送る", async () => {
    const document = await fetchDocument();

    expect(Object.keys(document.operations).sort()).toEqual([
      "replyPongToSubscriberPing",
      "sendMediaInfoToSubscribers",
    ]);
    expect(document.operations.sendMediaInfoToSubscribers.action).toBe("send");
    expect(document.operations.sendMediaInfoToSubscribers.summary).toBe(
      "再生中の音楽やアニメの更新を受け取る",
    );
    expect(document.operations.sendMediaInfoToSubscribers.messages).toEqual([
      { $ref: "#/channels/nowPlaying/messages/mediaInfo" },
    ]);
  });

  it("pingへの自動応答がある", async () => {
    const document = await fetchDocument();

    expect(document.operations.replyPongToSubscriberPing.action).toBe(
      "receive",
    );
    expect(document.operations.replyPongToSubscriberPing.summary).toBe(
      "`ping` への自動応答として `pong` を返す",
    );
    expect(document.operations.replyPongToSubscriberPing.messages).toEqual([
      { $ref: "#/channels/nowPlaying/messages/ping" },
    ]);
    expect(
      document.operations.replyPongToSubscriberPing.reply?.messages,
    ).toEqual([{ $ref: "#/channels/nowPlaying/messages/pong" }]);
    expect(document.channels.nowPlaying.messages.pong.payload?.enum).toEqual([
      AUTO_RESPONSE_RESPONSE,
    ]);
    expect(document.channels.nowPlaying.messages.ping.payload?.enum).toEqual([
      AUTO_RESPONSE_REQUEST,
    ]);
  });

  it("mediaInfoのexamplesにanimeとmusicが含まれる", async () => {
    const document = await fetchDocument();
    const examples = document.channels.nowPlaying.messages.mediaInfo.examples;

    expect(examples).toHaveLength(2);
    expect(examples?.map((example) => example.value.kind).sort()).toEqual([
      "anime",
      "music",
    ]);
    for (const example of examples ?? []) {
      expect(isMediaInfoMessage(example.value), example.name).toBe(true);
      expect(example.value, example.name).toHaveProperty("progressSeconds");
      expect(example.value, example.name).toHaveProperty("durationSeconds");
      expect(example.value, example.name).not.toHaveProperty("progress");
      expect(example.value, example.name).not.toHaveProperty("duration");
    }
  });

  it("progressSecondsとdurationSecondsの単位とplaybackStatusの定義が書かれている", async () => {
    const document = await fetchDocument();
    const schema = document.components.schemas.MediaInfoMessage;

    expect(schema.properties.progressSeconds.description).toContain("秒");
    expect(schema.properties.durationSeconds.description).toContain("秒");
    expect(schema.properties).not.toHaveProperty("progress");
    expect(schema.properties).not.toHaveProperty("duration");
    expect(schema.description).toContain("秒単位");
    expect(schema.description).not.toContain(
      "単位はこの仕様では定義されていない",
    );
    expect(schema.properties.playbackStatus.description).toContain("再生中");
    expect(schema.properties.playbackStatus.description).toContain("一時停止");
    expect(schema.properties.playbackStatus.description).toContain("再生終了");
    expect(schema.description).toContain("再生中を表す `Playing`");
    expect(schema.description).toContain("一時停止を表す `Paused`");
    expect(schema.description).toContain("再生終了を表す `Stopped`");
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
    expect(schema.properties.progressSeconds.type).toBe("number");
    expect(schema.properties.durationSeconds.type).toBe("number");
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
      ["progressSeconds", "123"],
      ["progressSeconds", Number.NaN],
      ["durationSeconds", Number.POSITIVE_INFINITY],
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
      "保存値が `mediaInfo` として不正な場合は送られない",
    );
  });
});
