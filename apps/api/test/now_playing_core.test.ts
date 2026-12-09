import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeSocket,
  configureAutoResponse,
  isSendableCloseCode,
  MEDIA_KEY,
  type MediaSocket,
  NowPlayingCore,
  type NowPlayingStorage,
} from "../src/now_playing_core";

const mediaInfo = (progress = 123): string =>
  JSON.stringify({
    type: "mediaInfo",
    kind: "anime",
    title: "テストアニメ",
    episode: "3",
    progress,
    duration: 1440,
    artist: "",
    album: "",
    artworkUrl: "",
    uri: "",
    playbackStatus: "Playing",
  });

const mediaInfoOfLength = (length: number): string => {
  const parsed = JSON.parse(mediaInfo()) as Record<string, unknown>;
  const empty = JSON.stringify({ ...parsed, title: "" });
  return JSON.stringify({
    ...parsed,
    title: "x".repeat(length - empty.length),
  });
};

const mediaInfoWithExtras = (): string =>
  JSON.stringify({
    ...(JSON.parse(mediaInfo()) as Record<string, unknown>),
    extraField: "x",
  });

const createStorage = (initial?: string) => {
  const values = new Map<string, string>();
  if (initial !== undefined) {
    values.set(MEDIA_KEY, initial);
  }
  const get = vi.fn((key: string) => Promise.resolve(values.get(key)));
  const put = vi.fn((key: string, value: string) => {
    values.set(key, value);
    return Promise.resolve();
  });
  const storage: NowPlayingStorage = { get, put };
  return { storage, get, put, values };
};

const createViewer = () => {
  const send = vi.fn<(data: string) => void>();
  const viewer: MediaSocket = { send };
  return { viewer, send };
};

const createCore = (
  storage: NowPlayingStorage,
  getViewers: () => Iterable<MediaSocket> = () => [],
): NowPlayingCore => new NowPlayingCore(storage, getViewers);

describe("NowPlayingCore.sendLatest", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("保存値が無ければ送らない", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { storage } = createStorage();
    const { viewer, send } = createViewer();

    await createCore(storage).sendLatest(viewer);

    expect(send).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("保存値があればそのまま送る", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = mediaInfo();
    const { storage } = createStorage(raw);
    const { viewer, send } = createViewer();

    await createCore(storage).sendLatest(viewer);

    expect(send).toHaveBeenCalledWith(raw);
    expect(warn).not.toHaveBeenCalled();
  });

  it("不正な保存値なら送らない", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { storage } = createStorage("{broken");
    const { viewer, send } = createViewer();

    await createCore(storage).sendLatest(viewer);

    expect(send).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "stored mediaInfo is invalid; skipping snapshot",
    );
  });

  it("追加フィールドを含む保存値もそのまま送る", async () => {
    const raw = mediaInfoWithExtras();
    const { storage } = createStorage(raw);
    const { viewer, send } = createViewer();

    await createCore(storage).sendLatest(viewer);

    expect(send).toHaveBeenCalledWith(raw);
  });

  it("storageのgetが例外を投げてもresolveする", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage: NowPlayingStorage = {
      get: () => Promise.reject(new Error("storage down")),
      put: () => Promise.resolve(),
    };
    const { viewer, send } = createViewer();

    await expect(
      createCore(storage).sendLatest(viewer),
    ).resolves.toBeUndefined();

    expect(send).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("socketのsendが例外を投げてもresolveする", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { storage } = createStorage(mediaInfo());
    const broken: MediaSocket = {
      send: () => {
        throw new Error("closed");
      },
    };

    await expect(
      createCore(storage).sendLatest(broken),
    ).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe("NowPlayingCore.publish", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("不正なメッセージは保存も配信もしない", async () => {
    const { storage, put } = createStorage();
    const { viewer, send } = createViewer();

    await createCore(storage, () => [viewer]).publish("{broken");

    expect(put).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("ちょうど65536文字のメッセージは保存して配信する", async () => {
    const raw = mediaInfoOfLength(65536);
    expect(raw.length).toBe(65536);
    const { storage, put } = createStorage();
    const { viewer, send } = createViewer();

    await createCore(storage, () => [viewer]).publish(raw);

    expect(put).toHaveBeenCalledWith(MEDIA_KEY, raw);
    expect(send).toHaveBeenCalledWith(raw);
  });

  it("65537文字のメッセージは保存も配信もしない", async () => {
    const raw = mediaInfoOfLength(65537);
    expect(raw.length).toBe(65537);
    const { storage, put } = createStorage();
    const { viewer, send } = createViewer();

    await createCore(storage, () => [viewer]).publish(raw);

    expect(put).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("追加フィールドを含むメッセージもそのまま保存して配信する", async () => {
    const raw = mediaInfoWithExtras();
    const { storage, put } = createStorage();
    const { viewer, send } = createViewer();

    await createCore(storage, () => [viewer]).publish(raw);

    expect(put).toHaveBeenCalledWith(MEDIA_KEY, raw);
    expect(send).toHaveBeenCalledWith(raw);
  });

  it("保存値が無ければ保存して全viewerへ配信する", async () => {
    const raw = mediaInfo();
    const { storage, put } = createStorage();
    const first = createViewer();
    const second = createViewer();

    await createCore(storage, () => [first.viewer, second.viewer]).publish(raw);

    expect(put).toHaveBeenCalledWith(MEDIA_KEY, raw);
    expect(first.send).toHaveBeenCalledWith(raw);
    expect(second.send).toHaveBeenCalledWith(raw);
  });

  it("同一メッセージなら保存も配信もしない", async () => {
    const raw = mediaInfo();
    const { storage, put } = createStorage(raw);
    const { viewer, send } = createViewer();
    const getViewers = vi.fn((): Iterable<MediaSocket> => [viewer]);

    await createCore(storage, getViewers).publish(raw);

    expect(put).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(getViewers).not.toHaveBeenCalled();
  });

  it("キーの順序だけが違う同一メッセージなら保存も配信もしない", async () => {
    const parsed = JSON.parse(mediaInfo()) as Record<string, unknown>;
    const reordered = JSON.stringify(
      Object.fromEntries(Object.entries(parsed).reverse()),
    );
    const { storage, put } = createStorage(mediaInfo());
    const { viewer, send } = createViewer();

    await createCore(storage, () => [viewer]).publish(reordered);

    expect(put).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("変化したメッセージなら保存して配信する", async () => {
    const next = mediaInfo(124);
    const { storage, put } = createStorage(mediaInfo(123));
    const { viewer, send } = createViewer();

    await createCore(storage, () => [viewer]).publish(next);

    expect(put).toHaveBeenCalledWith(MEDIA_KEY, next);
    expect(send).toHaveBeenCalledWith(next);
  });

  it("viewerの1つが例外を投げても残りへ配信しconsole.errorを出す", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { storage } = createStorage();
    const broken: MediaSocket = {
      send: () => {
        throw new Error("closed");
      },
    };
    const healthy = createViewer();

    await createCore(storage, () => [broken, healthy.viewer]).publish(
      mediaInfo(),
    );

    expect(healthy.send).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe("isSendableCloseCode", () => {
  it.each([1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 3000, 4999])(
    "%iは送信できる",
    (code) => {
      expect(isSendableCloseCode(code)).toBe(true);
    },
  );

  it.each([1004, 1005, 1006, 1012, 1015, 2999, 5000])(
    "%iは送信できない",
    (code) => {
      expect(isSendableCloseCode(code)).toBe(false);
    },
  );
});

describe("closeSocket", () => {
  const createSocket = () => {
    const close = vi.fn<(code?: number, reason?: string) => void>();
    return { socket: { close }, close };
  };

  it.each([1000, 1011, 3000, 4999])(
    "送信できるcode %iはcodeとreasonで閉じる",
    (code) => {
      const { socket, close } = createSocket();

      closeSocket(socket, code, "bye");

      expect(close).toHaveBeenCalledWith(code, "bye");
    },
  );

  it.each([1005, 1006, 1012, 5000])(
    "送信できないcode %iはcodeなしで閉じる",
    (code) => {
      const { socket, close } = createSocket();

      closeSocket(socket, code, "bye");

      expect(close).toHaveBeenCalledWith();
    },
  );
});

describe("configureAutoResponse", () => {
  it("ping/pongの組を設定する", () => {
    const setWebSocketAutoResponse =
      vi.fn<(request: string, response: string) => void>();

    configureAutoResponse({ setWebSocketAutoResponse });

    expect(setWebSocketAutoResponse).toHaveBeenCalledWith("ping", "pong");
  });
});
