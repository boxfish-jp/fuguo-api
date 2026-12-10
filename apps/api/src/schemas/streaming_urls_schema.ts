import {
  MAX_STREAMING_URL_LENGTH_CHARS,
  STREAMING_SITES,
} from "@fuguo-api/shared";
import { z } from "@hono/zod-openapi";

// JSON Schema の pattern ではポート範囲（65535 超）・不正なIPv6表記と WHATWG URL のスラッシュ・バックスラッシュ畳み込み（https:///path、https:\\host、空ポート）と完全一致できない https://url.spec.whatwg.org/
export const STREAMING_URL_PATTERN =
  "^[Hh][Tt][Tt][Pp][Ss]://(?:" +
  "\\[[0-9A-Fa-f:.]*:[0-9A-Fa-f:.]*\\]" +
  "|[^/@:\\[\\]\\s\\u0000-\\u0020\\u007f]+)" +
  "(?::[0-9]{1,5})?" +
  "(?:[/?#][^\\s\\u0000-\\u0020\\u007f]*)?$";

const hasWhitespaceOrControl = (value: string): boolean =>
  [...value].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code <= 0x20 || code === 0x7f || /\s/u.test(char);
  });

const isStreamingUrl = (value: string): boolean => {
  if (hasWhitespaceOrControl(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.host !== "" &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
};

export const StreamingUrlsValueSchema = z.object({
  niconico: z.string().nullable().openapi({
    example: "https://live.nicovideo.jp/watch/lv351748501",
    description: "ニコニコの配信URL。配信していなければnull",
  }),
  youtube: z.string().nullable().openapi({
    example: "https://www.youtube.com/watch?v=abc123",
    description: "YouTubeの配信URL。配信していなければnull",
  }),
});

export const StreamingUrlsSchema = StreamingUrlsValueSchema.nullable().openapi(
  "StreamingUrls",
  {
    description: "配信中のサイト別URL。配信していなければnull",
  },
);

export const StreamingUrlsPostSchema = z
  .object({
    site: z.enum(STREAMING_SITES).openapi({
      example: "niconico",
      description: "配信サイト",
    }),
    url: z
      .string()
      .max(MAX_STREAMING_URL_LENGTH_CHARS)
      .regex(new RegExp(STREAMING_URL_PATTERN))
      .refine(isStreamingUrl)
      .nullable()
      .openapi({
        example: "https://live.nicovideo.jp/watch/lv351748501",
        description: `配信URL。httpsのみでホスト名が必要、ユーザー情報・空白・制御文字は不可 ${MAX_STREAMING_URL_LENGTH_CHARS}文字まで。配信していなければnull`,
      }),
  })
  .openapi("StreamingUrlsPost", {
    description: "サイト別の配信URLを記録するための本文",
  });
