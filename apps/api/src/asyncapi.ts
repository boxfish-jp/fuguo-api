import {
  AUTO_RESPONSE_REQUEST,
  AUTO_RESPONSE_RESPONSE,
  MediaInfoMessageSchema,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import { z } from "zod";

const mediaInfoPayloadSchema: Record<string, unknown> = {
  ...z.toJSONSchema(MediaInfoMessageSchema),
  description:
    "再生中の音楽やアニメの更新時に送られる1通分のJSONである。`type` は常に `mediaInfo` である。文字列の `title`・`episode`・`artist`・`album`・`artworkUrl`・`uri` と、数値の `progressSeconds`・`durationSeconds`、`kind` と `playbackStatus` からなる。`progressSeconds` は再生位置、`durationSeconds` は総再生時間で、どちらも秒単位の数値である。`kind` は `anime`（アニメ）か `music`（音楽）であり、`playbackStatus` は再生中を表す `Playing`、一時停止を表す `Paused`、再生終了を表す `Stopped` のいずれかである。文字列は空の場合がある。スキーマで定義されていないフィールドが含まれていてもそのまま送られるため、受信側は知らないフィールドを無視してよい。",
  additionalProperties: true,
};
delete mediaInfoPayloadSchema.$schema;

const mediaInfoMessage = {
  name: "mediaInfo",
  payload: { $ref: "#/components/schemas/MediaInfoMessage" },
  examples: [
    {
      name: "anime",
      value: {
        type: "mediaInfo",
        kind: "anime",
        title: "アニメのタイトル",
        episode: "1",
        progressSeconds: 123,
        durationSeconds: 1440,
        artist: "",
        album: "",
        artworkUrl: "https://example.com/artwork.jpg",
        uri: "https://example.com/watch",
        playbackStatus: "Playing",
      },
    },
    {
      name: "music",
      value: {
        type: "mediaInfo",
        kind: "music",
        title: "曲のタイトル",
        episode: "",
        progressSeconds: 45,
        durationSeconds: 210,
        artist: "アーティスト名",
        album: "アルバム名",
        artworkUrl: "https://example.com/artwork.jpg",
        uri: "https://example.com/watch",
        playbackStatus: "Playing",
      },
    },
  ],
};

const pingMessage = {
  name: "ping",
  payload: { type: "string", enum: [AUTO_RESPONSE_REQUEST] },
  description:
    "接続中のクライアントが送れるテキスト `ping`。制御フレームではなく自動応答で `pong` が返る。",
};

const pongMessage = {
  name: "pong",
  payload: { type: "string", enum: [AUTO_RESPONSE_RESPONSE] },
  description: `テキスト ${AUTO_RESPONSE_REQUEST} への自動応答。WebSocketの制御フレームではない。`,
};

export const asyncApiDocument = {
  asyncapi: "3.0.0",
  info: {
    title: "fuguo-api 再生中の音楽やアニメの更新",
    version: "v1",
    description:
      "いま再生中の音楽やアニメの情報をWebSocketで受け取るための仕様。REST APIは /openapi.json を参照。",
  },
  servers: {
    wssApi: {
      host: "{host}",
      protocol: "wss",
      variables: {
        host: {
          default: "fuguo-api.example.com",
          description: "接続先APIのホスト名に置き換える。既定値は例である。",
        },
      },
      description: "https の API へ wss で接続する",
    },
    wsApi: {
      host: "{host}",
      protocol: "ws",
      variables: {
        host: {
          default: "localhost:8787",
          description:
            "接続先APIのホスト名（ポートを含む）に置き換える。既定値は例である。",
        },
      },
      description: "http の API へ ws で接続する",
    },
  },
  channels: {
    nowPlaying: {
      title: "再生中の音楽やアニメの更新",
      address: NOW_PLAYING_WS_PATH,
      description:
        "誰でも接続できるWebSocketエンドポイント。接続直後に最新の情報があれば1通送られ、以降は情報が変わったときだけ送られる（保存値がない場合と、保存値が `mediaInfo` として不正な場合は送られない）。クライアントが送れるテキストは `ping` のみで、自動応答の `pong` が返る。それ以外のテキストは無視される。切断されたら再接続してよい。再接続直後にも最新の情報があれば1通送られ、接続直後に送られてこない場合は次回の更新まで待つ。",
      messages: {
        mediaInfo: mediaInfoMessage,
        ping: pingMessage,
        pong: pongMessage,
      },
    },
  },
  operations: {
    sendMediaInfoToSubscribers: {
      action: "send",
      channel: { $ref: "#/channels/nowPlaying" },
      summary: "再生中の音楽やアニメの更新を受け取る",
      messages: [{ $ref: "#/channels/nowPlaying/messages/mediaInfo" }],
    },
    replyPongToSubscriberPing: {
      action: "receive",
      channel: { $ref: "#/channels/nowPlaying" },
      summary: "`ping` への自動応答として `pong` を返す",
      messages: [{ $ref: "#/channels/nowPlaying/messages/ping" }],
      reply: {
        channel: { $ref: "#/channels/nowPlaying" },
        messages: [{ $ref: "#/channels/nowPlaying/messages/pong" }],
      },
    },
  },
  components: {
    schemas: {
      MediaInfoMessage: mediaInfoPayloadSchema,
    },
  },
};
