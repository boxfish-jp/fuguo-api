# fuguo-api

ふぐおに関する情報を返す公開 API と、その API が参照する宅内サーバーの生存記録と配信 URL を管理するリポジトリです。公開 API は Cloudflare Workers で動き、宅内サーバーは streamingkit の hub から配信情報を購読します。配信 URL は変化のたびに、生存記録は `LIVENESS_INTERVAL_MS`（既定 5 分）ごとに Cloudflare KV に記録します。公開 API はこの値を参照します。

## 動作環境

- Nix（flakes）と `pnpm` 11.27.0。`nix develop` で Node.js 24 と `pnpm` が入ります。
- `x86_64-linux` で動作確認済みです。
- Cloudflare アカウント（Workers と KV）が必要です。
- 宅内サーバーは Node.js 22.9 以上で動きます。

## セットアップ

1. 依存をインストールします。

   ```sh
   nix develop
   pnpm install
   ```

2. KV namespace を作成し、表示された ID を `apps/api/wrangler.toml` の `id` に設定します。

   ```sh
   pnpm --filter @fuguo-api/api exec wrangler kv namespace create HOME_REPORTER_KV
   ```

3. `Workers KV Storage Write` 権限だけを持つ API トークンを作成します。

4. `apps/home-reporter/.env` を作成し、手順 2 と 3 で取得した値を設定します。

   ```sh
   CLOUDFLARE_ACCOUNT_ID=<account id>
   CLOUDFLARE_KV_NAMESPACE_ID=<namespace id>
   CLOUDFLARE_API_TOKEN=<api token>
   ```

5. 宅内サーバーを起動します。

   ```sh
   pnpm --filter @fuguo-api/home-reporter start
   ```

6. API をデプロイします。

   ```sh
   pnpm --filter @fuguo-api/api deploy
   ```

7. live メディア情報の配信を使う場合は、API のシークレットを登録します。`apps/api` の Worker `fuguo_api` に対して、次のコマンドを実行してください。

   ```sh
   pnpm --filter @fuguo-api/api exec wrangler secret put LIVE_UPDATE_SECRET
   ```

   wrangler にログインしていない場合は、先に `pnpm --filter @fuguo-api/api exec wrangler login` を実行します。手順 3 のトークンは `Workers KV Storage Write` 権限だけなので、デプロイやシークレット登録には使えません。シークレットは登録後すぐ反映され、再デプロイは不要です。

8. `apps/home-reporter/.env` に次を追加し、home-reporter を再起動します。

   ```sh
   FUGUO_API_BASE_URL=https://fuguo_api.<subdomain>.workers.dev
   LIVE_UPDATE_SECRET=<手順 7 で入力した値>
   ```

   `FUGUO_API_BASE_URL` にはスキームとホスト名だけを指定します。パスを付けると接続できません。両方の値が揃っていない場合、live 配信は無効のままになります。

## 生存記録と配信 URL の記録

home-reporter は streamingkit の hub へ接続し、配信 URL は `streaming_info` を受けるたびに KV の値と照合して変わっていれば記録し、生存記録は `LIVENESS_INTERVAL_MS`（既定 5 分）ごとに Cloudflare KV へ記録します。実装は [apps/home-reporter/src/liveness.ts](apps/home-reporter/src/liveness.ts) と [apps/home-reporter/src/streaming_urls.ts](apps/home-reporter/src/streaming_urls.ts) を参照してください。

## live メディア情報の配信

home-reporter は hub の `mediaInfo` を WebSocket で API へ転送し、API は接続中のクライアントへ同じメッセージを配信します。

| エンドポイント | 用途 | 認証 |
| --- | --- | --- |
| `wss://<api>/api/live/upstream` | home-reporter がメディア情報を送る | `Authorization: Bearer <LIVE_UPDATE_SECRET>` |
| `wss://<api>/api/live/ws` | クライアントがメディア情報を受け取る | なし |

`<api>` は `FUGUO_API_BASE_URL` のホスト名です。例えば `FUGUO_API_BASE_URL=https://fuguo_api.<subdomain>.workers.dev` なら、次のコマンドで接続できます。

```sh
npx wscat -c wss://fuguo_api.<subdomain>.workers.dev/api/live/ws
```

送受信するテキストは `mediaInfo` の JSON です。フィールドの定義は [apps/api/src/live_media.ts](apps/api/src/live_media.ts) を参照してください。

```json
{"type":"mediaInfo","kind":"anime","title":"...","episode":"3","progress":123,"duration":1440,"artist":"","album":"","artworkUrl":"","uri":"","playbackStatus":"Playing"}
```

- 接続直後に最新値が 1 通届きます。まだ値がなければ何も届きません。
- 以降は値が変わったときだけ届きます。
- テキストの `ping` を送るとテキストの `pong` が返ります。WebSocket の制御フレームではありません。
- home-reporter は切断されると指数バックオフ（1 → 2 → 4 → 8 → 16 → 30 秒）で再接続します。

## Nix での起動

`nix run` で宅内サーバーを起動できます。`apps/home-reporter/.env` は自動では読まれないため、環境変数はシェルから渡します。

```sh
export CLOUDFLARE_ACCOUNT_ID=YOUR_ACCOUNT_ID
export CLOUDFLARE_KV_NAMESPACE_ID=YOUR_NAMESPACE_ID
export CLOUDFLARE_API_TOKEN=YOUR_API_TOKEN
nix run .#home-reporter
```

`YOUR_*` は手元の値に置き換えます。

`nix build` で実行ファイルを取り出せます。上の export を済ませたシェルで実行します。

```sh
nix build .#home-reporter
./result/bin/home-reporter
```

### home-manager

flake の input にこのリポジトリを追加し、ユーザーサービスとして常駐させます。次の例の `x86_64-linux` は動作環境に合わせて変えてください。`home.stateVersion` は home-manager を使い始めたリリースに合わせます（この例は `26.11`）。

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    home-manager.url = "github:nix-community/home-manager";
    home-manager.inputs.nixpkgs.follows = "nixpkgs";
    fuguo-api.url = "github:boxfish-jp/fuguo-api";
  };

  outputs =
    inputs@{
      nixpkgs,
      home-manager,
      ...
    }:
    {
      homeConfigurations."<name>" = home-manager.lib.homeManagerConfiguration {
        pkgs = nixpkgs.legacyPackages.x86_64-linux;
        modules = [
          {
            imports = [ inputs.fuguo-api.homeManagerModules.default ];

            home.username = "<name>";
            home.homeDirectory = "/home/<name>";
            home.stateVersion = "26.11";

            services.home-reporter = {
              enable = true;
              environmentFile = "/run/secrets/home-reporter.env";
              intervalMs = 300000;
              ttlSeconds = 600;
              liveApiUrl = "https://fuguo_api.<subdomain>.workers.dev";
            };
          }
        ];
      };
    };
}
```

例の設定を反映します。

```sh
home-manager switch --flake .#<name>
```

`<name>` はユーザー名に置き換えます。`environmentFile` には `CLOUDFLARE_*` と、live 配信を使う場合は `LIVE_UPDATE_SECRET` を KEY=VALUE 形式で書いたファイルを指定します。`LIVE_UPDATE_SECRET` の値は手順 7 で Worker に登録したものと一致させてください。ファイルの所有者をサービス実行ユーザーにし、`chmod 600` で保護します（例: `chown <name> /run/secrets/home-reporter.env && chmod 600 /run/secrets/home-reporter.env`）。`environmentFile` は文字列で指定し、path literal は使わないでください。

`intervalMs` は KV への書き込み間隔、`ttlSeconds` は書き込む値の失効秒に対応します。上は既定値で、`intervalMs < ttlSeconds * 1000` を満たす必要があります。`streamingKitHubUrl` は `STREAMING_KIT_HUB_URL` に対応し、既定値は `http://localhost:8888` です。`liveApiUrl` を設定すると `FUGUO_API_BASE_URL` が渡されますが、`LIVE_UPDATE_SECRET` が無い場合は live 配信は無効のままになります。

ユーザーサービスはログイン中しか動きません。常駐させるには linger を有効にします。NixOS では `users.users.<name>.linger = true;`、NixOS 以外では `loginctl enable-linger <name>` を設定します。

## 設定

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | はい | KV を所有するアカウント ID |
| `CLOUDFLARE_KV_NAMESPACE_ID` | はい | 生存記録と配信 URL を書く namespace ID |
| `CLOUDFLARE_API_TOKEN` | はい | `Workers KV Storage Write` 権限のトークン |
| `LIVENESS_INTERVAL_MS` | いいえ | KV への書き込み間隔（既定 300000） |
| `LIVENESS_TTL_SECONDS` | いいえ | KV に書き込む値の失効秒（既定 600） |
| `STREAMING_KIT_HUB_URL` | いいえ | streamingkit hub の URL（既定 `http://localhost:8888`）。http または https のみ |
| `FUGUO_API_BASE_URL` | いいえ | live 配信の送信先 API のスキームとホスト名（パスなし、例 `https://fuguo_api.<subdomain>.workers.dev`）。`LIVE_UPDATE_SECRET` と両方設定したときだけ有効 |
| `LIVE_UPDATE_SECRET` | いいえ | live 配信の上り認証トークン。`wrangler secret put LIVE_UPDATE_SECRET` で登録した値と一致させる |

## API

API の仕様は `/openapi.json` の OpenAPI スキーマで確認できます。ブラウザでは `/docs` に API リファレンスがあります。WebSocket のエンドポイント（`/api/live/ws`, `/api/live/upstream`）は OpenAPI に含まれないため、[live メディア情報の配信](#live-メディア情報の配信)を参照してください。
