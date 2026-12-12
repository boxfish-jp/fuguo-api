# fuguo-api

ふぐおに関する情報を返す公開 API のコードです。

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

2. wrangler にログインしていない場合は、先にログインします。KV namespace の作成とデプロイにはこのログイン（または権限のある API トークン）が必要です。

   ```sh
   pnpm --filter @fuguo-api/api exec wrangler login
   ```

3. KV namespace を作成し、表示された ID を `apps/api/wrangler.toml` の本番と staging 両方の `kv_namespaces` の `id` に設定します。

   ```sh
   pnpm --filter @fuguo-api/api exec wrangler kv namespace create HOME_REPORTER_KV
   ```

4. home-reporter → Worker 間の認証用に Ed25519 鍵ペアを生成します。秘密鍵は宅内サーバーにだけ置き、公開鍵だけを Worker の設定に登録します。

   ```sh
   mkdir -p ~/.config/home-reporter
   openssl genpkey -algorithm ED25519 -out ~/.config/home-reporter/home-reporter.key
   openssl pkey -in ~/.config/home-reporter/home-reporter.key -pubout -outform DER | base64
   ```

   - 最後のコマンドの出力（SPKI DER の base64）を、`apps/api/wrangler.toml` の `[vars]` と `[env.staging.vars]` の両方の `HOME_REPORTER_PUBLIC_KEY` に設定します。公開鍵は秘密ではないのでリポジトリにコミットして構いません。
   - 秘密鍵の置き場所を既定パス以外にする場合は、生成先をそのパスに変え、手順 6 で `HOME_REPORTER_PRIVATE_KEY_PATH` を設定してください。
   - 設定したら必ずコミットして push してください。CI は main への push でリポジトリの `wrangler.toml` から再デプロイします。コミットしていないと、次回の CI デプロイで公開鍵が未設定に戻り、すべての書き込みと home-reporter からの WebSocket 接続が 401 になります。

5. API をデプロイします。手順 4 で設定した公開鍵はこのときに反映されます（リポジトリにコミットした設定でデプロイしてください）。

   ```sh
   pnpm --filter @fuguo-api/api deploy
   ```

6. `apps/home-reporter/.env.example` をコピーして `apps/home-reporter/.env` を作り、デプロイ出力に表示された URL を `FUGUO_API_BASE_URL` に設定します。スキームとホスト名だけを指定してください（パスは付けられません）。例の `<subdomain>` は Cloudflare のサブドメインに置き換えます。

   ```sh
   cp apps/home-reporter/.env.example apps/home-reporter/.env
   ```

   ```sh
   FUGUO_API_BASE_URL=https://fuguo_api.<subdomain>.workers.dev
   # 秘密鍵を既定パス以外に置く場合だけ設定
   # HOME_REPORTER_PRIVATE_KEY_PATH=/path/to/home-reporter.key
   ```

7. 宅内サーバーを起動し、API に反映されていることを確認します。

   ```sh
   pnpm --filter @fuguo-api/home-reporter start
   curl https://fuguo_api.<subdomain>.workers.dev/api/server_status
   ```

   `{"alive":true}` が返れば成功です。宅内サーバーの起動ログに `401: unauthorized` が出る場合は、公開鍵の設定か時計のずれ（書き込みAPIでは300秒、再生中情報のWebSocket接続では60秒）を確認してください。

## 記録

home-reporter は streamingkit の hub から配信情報を受け取り、Worker の書き込みエンドポイント経由で記録します。書き込みエンドポイントのパラメータとエラーコードは公開仕様には載っていないため、[apps/api/src/routes/home_reporter_routes.ts](apps/api/src/routes/home_reporter_routes.ts) と [apps/api/src/schemas](apps/api/src/schemas) を見てください。署名対象の文字列は [packages/shared/src/home_reporter_auth.ts](packages/shared/src/home_reporter_auth.ts) の `formatHomeReporterSignedPayload` です。署名の検証条件は [apps/api/src/verify_home_reporter_signature.ts](apps/api/src/verify_home_reporter_signature.ts) を見てください。

## 再生中の音楽やアニメの更新

WebSocket の仕様は `/asyncapi.json` の AsyncAPI ドキュメントを参照してください。接続先は `wss://<api>/api/now_playing/ws` です。`<api>` は `FUGUO_API_BASE_URL` のホスト名で、例えば次のコマンドで接続できます。ブラウザでは同じホストの `/docs` の WebSocket API タブからも確認できます。

```sh
npx wscat -c wss://fuguo_api.<subdomain>.workers.dev/api/now_playing/ws
```

## Nix での起動

`nix run` で宅内サーバーを起動できます。`apps/home-reporter/.env` は自動では読まれないため、環境変数はシェルから渡します。秘密鍵は既定パス（`~/.config/home-reporter/home-reporter.key`）に置くか、`HOME_REPORTER_PRIVATE_KEY_PATH` でパスを指定してください。

```sh
export FUGUO_API_BASE_URL=https://fuguo_api.<subdomain>.workers.dev
nix run .#home-reporter
```

`nix build` で実行ファイルを取り出せます。上の export を済ませたシェルで実行します。

```sh
nix build .#home-reporter
./result/bin/home-reporter
```

### home-manager

flake の input にこのリポジトリを追加し、ユーザーサービスとして登録します。次の例の `x86_64-linux` は動作環境に合わせて変えてください。`home.stateVersion` は home-manager を使い始めたリリースに合わせます（この例は `26.11`）。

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
              # environmentFile は任意です。追加の環境変数が要る場合だけ指定します。
              # environmentFile = "/run/secrets/home-reporter.env";
              intervalMs = 300000;
              ttlSeconds = 600;
              apiUrl = "https://fuguo_api.<subdomain>.workers.dev";
              privateKeyFile = "/home/<name>/.config/home-reporter/home-reporter.key";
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

- `<name>` はユーザー名に置き換えます。`privateKeyFile` には秘密鍵ファイルの絶対パスを指定します（`~` は展開されません。未設定の場合は `~/.config/home-reporter/home-reporter.key` が使われます）。
- `environmentFile` は任意です。使う場合は文字列で指定し、path literal は使わないでください。
- `intervalMs` は記録の間隔、`ttlSeconds` は記録の失効秒に対応します。`intervalMs < ttlSeconds * 1000` を満たす必要があります。
- `apiUrl` は `FUGUO_API_BASE_URL` に対応します。
- `streamingKitHubUrl` は `STREAMING_KIT_HUB_URL` に対応します。

ユーザーサービスはログイン中しか動きません。

## 設定

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| `FUGUO_API_BASE_URL` | はい | Worker API のスキームとホスト名（パスなし、例 `https://fuguo_api.<subdomain>.workers.dev`） |
| `HOME_REPORTER_PRIVATE_KEY_PATH` | いいえ | Ed25519 秘密鍵ファイルのパス（既定 `~/.config/home-reporter/home-reporter.key`） |
| `LIVENESS_INTERVAL_MS` | いいえ | 記録の間隔（既定 300000） |
| `LIVENESS_TTL_SECONDS` | いいえ | 記録の失効秒（既定 600） |
| `STREAMING_KIT_HUB_URL` | いいえ | streamingkit hub の URL（既定 `http://localhost:8888`）。http または https のみ |

## API

REST API の仕様は `/openapi.json` の OpenAPI スキーマで確認できます。ブラウザでは `FUGUO_API_BASE_URL` と同じホストの `/docs` に API リファレンスがあり、REST API と WebSocket API（AsyncAPI、`/asyncapi.json`）をページ内で切り替えて見られます。

## CI/CD

`main` への push で本番 API、`dev` への push で staging へデプロイします（[.github/workflows/ci.yml](.github/workflows/ci.yml)）。

デプロイには次のシークレットが必要です。リポジトリ全体、または `production` / `staging` 環境に登録します。

| シークレット | 説明 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workers をデプロイする権限（例: `Workers Scripts:Edit`）を持つ API トークン |
| `CLOUDFLARE_ACCOUNT_ID` | デプロイ先の Cloudflare アカウント ID |

staging 環境は本番と同じ KV namespace（`HOME_REPORTER_KV`）を参照し、専用の namespace は作りません。そのため staging 経由の書き込みも本番データを変えます。CLI やダッシュボードからの書き込みも本番データを変更します。now_playing の最新値は本番と staging で別々に保存されます。

namespace を分離する場合は、別の title で staging 用の namespace を作成し、その ID を `apps/api/wrangler.toml` の `[env.staging]` の `kv_namespaces` の `id` に設定して、staging をデプロイし直してください。

staging 用 home-reporter は、本番の `apps/home-reporter/.env` とは別の env ファイルを作り、`FUGUO_API_BASE_URL` だけを staging Worker の URL に変えて起動します。通常の `start` は本番の `.env` を読むため、専用ファイルを指定してください。`pnpm --filter` は `apps/home-reporter` で実行されるため、`.env.staging` はそのディレクトリからの相対パスです。

```sh
cp apps/home-reporter/.env apps/home-reporter/.env.staging
# .env.staging の FUGUO_API_BASE_URL を staging Worker の URL に変えてください
pnpm --filter @fuguo-api/home-reporter exec node --env-file=.env.staging --import tsx src/index.ts
```

home-manager モジュールは home-reporter を1つだけ定義するため、この例では2インスタンス目を設定できません。

**注意:** 本番 home-reporter は本番 API のまま維持してください。唯一の home-reporter を staging API 向けに切り替えると、本番 API への書き込みが止まります。稼働状態の記録が失効すると、配信 URL の API は null を返します。
