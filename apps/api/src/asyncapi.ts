import {
  AUTO_RESPONSE_REQUEST,
  AUTO_RESPONSE_RESPONSE,
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
  NOW_PLAYING_UPSTREAM_PATH,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import { MAX_MEDIA_INFO_LENGTH_CHARS } from "./now_playing_core";

const mediaInfoMessage = {
  name: "mediaInfo",
  payload: { $ref: "#/components/schemas/MediaInfoMessage" },
};

const pingMessage = {
  name: "ping",
  payload: { type: "string", enum: [AUTO_RESPONSE_REQUEST] },
  description: "接続中のクライアントが送れるテキスト。自動応答で pong が返る",
};

const pongMessage = {
  name: "pong",
  payload: { type: "string", enum: [AUTO_RESPONSE_RESPONSE] },
  description: `テキスト ${AUTO_RESPONSE_REQUEST} への自動応答。WebSocketの制御フレームではない`,
};

const signedPayloadDescription =
  "署名対象は method・path・timestamp・本文のSHA-256 hex を改行区切りで連結した文字列（<method>\\n<path>\\n<timestamp>\\n<sha256hex(body)>）";

export const asyncApiDocument = {
  asyncapi: "3.0.0",
  info: {
    title: "fuguo-api now_playing",
    version: "v1",
    description:
      "再生中メディア情報（now_playing）のWebSocket配信とhome-reporterからの転送の仕様。REST APIは /openapi.json を参照。",
  },
  servers: {
    wssApi: {
      host: "{host}",
      protocol: "wss",
      variables: {
        host: {
          default: "fuguo-api.example.com",
          description: "https の API ホスト名",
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
          description: "http の API ホスト名",
        },
      },
      description: "http の API へ ws で接続する",
    },
  },
  channels: {
    nowPlaying: {
      address: NOW_PLAYING_WS_PATH,
      description:
        "公開購読用エンドポイント（サーバから購読者へ送る）。接続直後に保存済みの最新値があれば snapshot として1通送られるが、保存値がない場合と保存値が mediaInfo として不正な場合は何も送られない。以降は値が変わったときだけ送られる。購読側が送れるテキストは ping のみで自動応答の pong が返り、それ以外のテキストは無視される。",
      messages: {
        mediaInfo: mediaInfoMessage,
        ping: pingMessage,
        pong: pongMessage,
      },
    },
    nowPlayingUpstream: {
      address: NOW_PLAYING_UPSTREAM_PATH,
      description:
        "home-reporterがメディア情報を送るエンドポイント（サーバが受信する）。接続にはEd25519署名ヘッダが必要で、検証に失敗したりヘッダが欠落したりした場合は 401 unauthorized で接続しない。不正なメッセージ・最大長超過・非テキストメッセージは保存も転送もされず、接続も切断されない。内容が前回と同一（キーの順序差を含む）のメッセージは保存も配信もされない。必須フィールド以外の追加フィールドはそのまま保存・転送される。ping への自動応答の pong もこの接続で返る。",
      messages: {
        mediaInfo: mediaInfoMessage,
        ping: pingMessage,
        pong: pongMessage,
      },
      "x-maxMessageLengthChars": MAX_MEDIA_INFO_LENGTH_CHARS,
    },
  },
  operations: {
    sendMediaInfoToSubscribers: {
      action: "send",
      channel: { $ref: "#/channels/nowPlaying" },
      summary: "メディア情報を購読者へ配信する",
      messages: [{ $ref: "#/channels/nowPlaying/messages/mediaInfo" }],
    },
    replyPongToSubscriberPing: {
      action: "receive",
      channel: { $ref: "#/channels/nowPlaying" },
      summary: "購読側のpingへpongを自動応答する",
      messages: [{ $ref: "#/channels/nowPlaying/messages/ping" }],
      reply: {
        channel: { $ref: "#/channels/nowPlaying" },
        messages: [{ $ref: "#/channels/nowPlaying/messages/pong" }],
      },
    },
    receiveMediaInfoFromHomeReporter: {
      action: "receive",
      channel: { $ref: "#/channels/nowPlayingUpstream" },
      summary: "home-reporterからメディア情報を受信する",
      security: [{ homeReporterTimestamp: [], homeReporterSignature: [] }],
      messages: [{ $ref: "#/channels/nowPlayingUpstream/messages/mediaInfo" }],
    },
    replyPongToUpstreamPing: {
      action: "receive",
      channel: { $ref: "#/channels/nowPlayingUpstream" },
      summary: "home-reporterからの接続のpingへpongを自動応答する",
      security: [{ homeReporterTimestamp: [], homeReporterSignature: [] }],
      messages: [{ $ref: "#/channels/nowPlayingUpstream/messages/ping" }],
      reply: {
        channel: { $ref: "#/channels/nowPlayingUpstream" },
        messages: [{ $ref: "#/channels/nowPlayingUpstream/messages/pong" }],
      },
    },
  },
  components: {
    schemas: {
      MediaInfoMessage: {
        type: "object",
        description:
          "送受信するテキストJSONの形式。必須フィールド以外が含まれていても、そのまま保存・転送される。",
        required: [
          "type",
          "kind",
          "title",
          "episode",
          "progress",
          "duration",
          "artist",
          "album",
          "artworkUrl",
          "uri",
          "playbackStatus",
        ],
        properties: {
          type: { type: "string", enum: ["mediaInfo"] },
          kind: { type: "string", enum: ["anime", "music"] },
          title: { type: "string" },
          episode: { type: "string" },
          progress: { type: "number" },
          duration: { type: "number" },
          artist: { type: "string" },
          album: { type: "string" },
          artworkUrl: { type: "string" },
          uri: { type: "string" },
          playbackStatus: {
            type: "string",
            enum: ["Playing", "Paused", "Stopped"],
          },
        },
        additionalProperties: true,
      },
    },
    securitySchemes: {
      homeReporterTimestamp: {
        type: "apiKey",
        in: "header",
        name: HOME_REPORTER_TIMESTAMP_HEADER,
        description: `接続時に ${HOME_REPORTER_TIMESTAMP_HEADER}（Unix秒）と ${HOME_REPORTER_SIGNATURE_HEADER}（Ed25519署名のbase64）の2ヘッダで検証する。タイムスタンプの許容ずれは60秒で、検証に失敗した場合とヘッダが欠落した場合は 401 unauthorized で接続しない。`,
      },
      homeReporterSignature: {
        type: "apiKey",
        in: "header",
        name: HOME_REPORTER_SIGNATURE_HEADER,
        description: `接続時に ${HOME_REPORTER_TIMESTAMP_HEADER}（Unix秒）と ${HOME_REPORTER_SIGNATURE_HEADER}（Ed25519署名のbase64）の2ヘッダで検証する。${signedPayloadDescription}。home-reporterからの接続は GET・${NOW_PLAYING_UPSTREAM_PATH}・空本文で、タイムスタンプの許容ずれは60秒。検証に失敗した場合とヘッダが欠落した場合は 401 unauthorized で接続しない。公開鍵を差し替えても接続中の接続は切断されないため、失効を急ぐ場合は接続を切る手段が別途必要。`,
      },
    },
  },
};
