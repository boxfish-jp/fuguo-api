# fuguo-api

ふぐおに関する情報を返す公開 API と、その API が参照する宅内サーバーの生存記録と配信 URL を管理するリポジトリです。公開 API は Cloudflare Workers で動き、宅内サーバーは streamingkit の hub から配信情報を購読します。配信 URL は変化のたびに、生存記録は `LIVENESS_INTERVAL_MS`（既定 5 分）ごとに、Worker の書き込みエンドポイント経由で Cloudflare KV に記録します（認証は Ed25519 署名）。公開 API はこの値を参照し、再生中のメディア情報（now_playing）は WebSocket でも公開配信します。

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
   chmod 600 ~/.config/home-reporter/home-reporter.key
   openssl pkey -in ~/.config/home-reporter/home-reporter.key -pubout -outform DER | base64
   ```

   最後のコマンドの出力（SPKI DER の base64）を、`apps/api/wrangler.toml` の `[vars]` と `[env.staging.vars]` の両方の `HOME_REPORTER_PUBLIC_KEY` に設定します。公開鍵は秘密ではないのでリポジトリにコミットして構いません。秘密鍵の置き場所を既定パス以外にする場合は、生成先をそのパスに変え、手順 6 で `HOME_REPORTER_PRIVATE_KEY_PATH` を設定してください。staging へは CI の `dev` への push か `wrangler deploy --env staging` で反映されます。それまでは staging の書き込みは公開鍵未設定のためすべて 401 になります。設定したら必ずコミットして push してください。CI は main への push でリポジトリの `wrangler.toml` から再デプロイするため、コミットしていないと次回の CI デプロイで公開鍵が未設定に戻り、すべての書き込みと上り接続が 401 になります。

5. API をデプロイします。手順 4 で設定した公開鍵はこのときに反映されます（リポジトリにコミットした設定でデプロイしてください）。

   ```sh
   pnpm --filter @fuguo-api/api deploy
   ```

6. `apps/home-reporter/.env.example` をコピーして `apps/home-reporter/.env` を作り、デプロイ出力に表示された URL を `FUGUO_API_BASE_URL` に設定します。スキームとホスト名だけを指定してください（パスは付けられません）。

   ```sh
   cp apps/home-reporter/.env.example apps/home-reporter/.env
   ```

   ```sh
   FUGUO_API_BASE_URL=https://fuguo_api.<subdomain>.workers.dev
   # 秘密鍵を既定パス以外に置く場合だけ設定
   # HOME_REPORTER_PRIVATE_KEY_PATH=/path/to/home-reporter.key
   ```

7. 宅内サーバーを起動し、生存記録が書けていることを確認します。

   ```sh
   pnpm --filter @fuguo-api/home-reporter start
   curl https://fuguo_api.<subdomain>.workers.dev/api/server_status
   ```

   `{"alive":true}` が返れば書き込みが成功しています。起動ログの後に `401: unauthorized` が出る場合は、公開鍵の取り違え（base64 のコピー間違い）か、宅内サーバーの時刻ずれ（署名の許容範囲は 300 秒）を疑ってください。

## 生存記録と配信 URL の記録

home-reporter は streamingkit の hub へ接続します。

- 配信 URL は `streaming_info` を受けるたびに前回の送信値と照合し、変わっていれば記録します。
- 生存記録は `LIVENESS_INTERVAL_MS`（既定 5 分）ごとに記録します。

書き込みは KV へ直接ではなく、Ed25519 署名付きの POST で Worker の書き込みエンドポイント（`POST /api/server_status`、`POST /api/streaming_urls`）を呼び、Worker が KV binding で書きます。署名の時刻許容範囲は書き込みが 300 秒、now_playing 上り接続が 60 秒です。宅内サーバーの時計を NTP 等で同期しておいてください。POST の本文は 16KB までで、超過は 413、認証失敗は 401、不正な本文は 400、成功は 204 を返します。KV への書き込みに失敗した場合は 500 を返します。署名ペイロードは method・path・timestamp・body の SHA-256 hex を改行区切りで連結したもので、書式は `packages/shared/src/home_reporter_auth.ts` にあります。公開鍵を差し替えても接続中の上り WebSocket は切断されないため、鍵の失効を急ぐ場合は接続を切る手段を別途用意してください。

## now_playing メディア情報の配信

home-reporter は hub の `mediaInfo` を WebSocket で API へ転送し、API は接続中のクライアントへ同じメッセージを配信します。

| エンドポイント | 用途 | 認証 |
| --- | --- | --- |
| `wss://<api>/api/now_playing/upstream` | home-reporter がメディア情報を送る | Ed25519 署名ヘッダ（`X-Home-Timestamp` / `X-Home-Signature`） |
| `wss://<api>/api/now_playing/ws` | クライアントがメディア情報を受け取る | なし |

`<api>` は `FUGUO_API_BASE_URL` のホスト名です。例えば `FUGUO_API_BASE_URL=https://fuguo_api.<subdomain>.workers.dev` なら、次のコマンドで接続できます。

```sh
npx wscat -c wss://fuguo_api.<subdomain>.workers.dev/api/now_playing/ws
```

送受信するテキストは `mediaInfo` の JSON です。フィールドの定義は [packages/shared/src/media_info.ts](packages/shared/src/media_info.ts) を参照してください。

```json
{"type":"mediaInfo","kind":"anime","title":"...","episode":"3","progress":123,"duration":1440,"artist":"","album":"","artworkUrl":"","uri":"","playbackStatus":"Playing"}
```

- 接続直後に最新値が 1 通届きます。まだ値がなければ何も届きません。
- 以降は値が変わったときだけ届きます。
- テキストの `ping` を送るとテキストの `pong` が返ります。WebSocket の制御フレームではありません。
- home-reporter は切断されると指数バックオフ（1 → 2 → 4 → 8 → 16 → 30 秒）で再接続します。
- hub が切断されている間も、最後に受信したメディア情報を保持し続け、接続してきたクライアントへ snapshot として配ります。値を合成したり消去したりはせず、hub の再接続後に届く次の `mediaInfo` で更新されます。配信 URL は hub 切断時に null へ落とされますが、now_playing の扱いはそれとは異なります。
- 上りメッセージは最大 65,536 文字までです。必須フィールド以外の追加フィールドが含まれていても、そのまま保存・転送されます。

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

`<name>` はユーザー名に置き換えます。`privateKeyFile` には秘密鍵ファイルの絶対パスを指定します（`~` は展開されません。未設定の場合は `~/.config/home-reporter/home-reporter.key` が使われます）。鍵ファイルの所有者をサービス実行ユーザーにし、`chmod 600` で保護します（例: `chown <name> ~/.config/home-reporter/home-reporter.key && chmod 600 ~/.config/home-reporter/home-reporter.key`）。`environmentFile` は任意で、`HOME_REPORTER_PRIVATE_KEY_PATH` など追加の環境変数を KEY=VALUE 形式で渡したい場合だけ指定します。使う場合は文字列で指定し、path literal は使わないでください。

`intervalMs` は KV への書き込み間隔、`ttlSeconds` は書き込む値の失効秒に対応します。上は既定値で、`intervalMs < ttlSeconds * 1000` を満たす必要があります。`streamingKitHubUrl` は `STREAMING_KIT_HUB_URL` に対応し、既定値は `http://localhost:8888` です。`apiUrl` は必須で、`FUGUO_API_BASE_URL` として渡されます（スキームとホスト名のみ。パスは付けられません）。

ユーザーサービスはログイン中しか動きません。常駐させるには linger を有効にします。NixOS では `users.users.<name>.linger = true;`、NixOS 以外では `loginctl enable-linger <name>` を設定します。

## 設定

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| `FUGUO_API_BASE_URL` | はい | Worker API のスキームとホスト名（パスなし、例 `https://fuguo_api.<subdomain>.workers.dev`） |
| `HOME_REPORTER_PRIVATE_KEY_PATH` | いいえ | Ed25519 秘密鍵ファイルのパス（既定 `~/.config/home-reporter/home-reporter.key`） |
| `LIVENESS_INTERVAL_MS` | いいえ | KV への書き込み間隔（既定 300000） |
| `LIVENESS_TTL_SECONDS` | いいえ | KV に書き込む値の失効秒（既定 600） |
| `STREAMING_KIT_HUB_URL` | いいえ | streamingkit hub の URL（既定 `http://localhost:8888`）。http または https のみ |

## API

API の仕様は `/openapi.json` の OpenAPI スキーマで確認できます。ブラウザでは `/docs` に API リファレンスがあります。WebSocket のエンドポイント（`/api/now_playing/ws`, `/api/now_playing/upstream`）は OpenAPI に含まれないため、[now_playing メディア情報の配信](#now_playing-メディア情報の配信)を参照してください。署名付き POST（`/api/server_status`・`/api/streaming_urls` への POST）も OpenAPI には含まれません。

## CI/CD

GitHub Actions で lint・型検査・テストを実行し、ブランチに応じて API をデプロイします（[.github/workflows/ci.yml](.github/workflows/ci.yml)）。

- `main` / `dev` への push と pull request で `lint`・`typecheck`・`test` が走ります。
- `main` への push は本番 API、`dev` への push はテスト環境（staging）へデプロイします。

ローカルでも同じチェックを実行できます。

```sh
nix run .#lint
nix run .#typecheck
nix run .#test
```

デプロイには次のシークレットが必要です。リポジトリ全体、または `production` / `staging` 環境に登録します。

| シークレット | 説明 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workers をデプロイする権限（例: `Workers Scripts:Edit`）を持つ API トークン |
| `CLOUDFLARE_ACCOUNT_ID` | デプロイ先の Cloudflare アカウント ID |

`production` / `staging` environment を使う場合は、environment secret を登録する前に GitHub で environment を作成してください。`dev` ブランチはまだ無いため、staging へのデプロイを始めるときに作成します。pull request ではデプロイは実行されません。

environment secret を `production` / `staging` で分ける場合、staging の `CLOUDFLARE_ACCOUNT_ID` は production と同じアカウントを指してください。KV namespace はアカウント単位で、staging Worker は本番 KV を bind するためです。

staging 環境は本番と同じ KV namespace（`HOME_REPORTER_KV`）を参照します。専用の namespace は作りません。staging 用 home-reporter の書き込みも staging Worker 経由で本番 namespace に入るため、本番のデータをそのまま参照できます。ただし now_playing の最新値（DO storage）は本番と staging で別物です。

ただし staging の binding は本番 KV を指すため、CLI やダッシュボードからの書き込み操作は本番データを変更します。例えば `pnpm --filter @fuguo-api/api exec wrangler kv key put --env staging --binding HOME_REPORTER_KV <KEY> <VALUE>` は staging の設定で本番 KV に書き込みます。配信 URL や生存記録を書き換えるテストも同様です。

namespace を分離する場合は、次の手順で行います。

1. staging 用 namespace を作成します。`wrangler kv namespace create` の title は既存の namespace と重複できないため、別の title を付けます。このコマンドには `pnpm install` 済みの環境と、セットアップ手順 2 の `wrangler login`（または権限のある API トークン）が必要です。

   ```sh
   pnpm --filter @fuguo-api/api exec wrangler kv namespace create HOME_REPORTER_KV_STAGING
   ```

2. 返ってきた ID を `apps/api/wrangler.toml` の `[env.staging]` にある `kv_namespaces` の `id` に設定し、staging をデプロイし直します。

   ```sh
   pnpm --filter @fuguo-api/api exec wrangler deploy --env staging
   ```

3. staging 用 home-reporter を別途動かします。staging 用インスタンス専用の `apps/home-reporter/.env.staging` を作成します。本番の `apps/home-reporter/.env` をコピーし、`FUGUO_API_BASE_URL` だけ staging Worker の URL に変えてください（例: `https://fuguo_api-staging.<subdomain>.workers.dev`）。`HOME_REPORTER_PRIVATE_KEY_PATH` を設定している場合はセットアップ手順 4 で生成した鍵のパスが必要です。本番の `apps/home-reporter/.env` は変更しないでください。本番の `start` スクリプトは `--env-file-if-exists=.env` を使うため、staging 用は専用ファイルを `--env-file` で指定して起動します（`pnpm --filter` の exec は `apps/home-reporter` で実行されるため、`.env.staging` はそのディレクトリからの相対パスです）。

   ```sh
   pnpm --filter @fuguo-api/home-reporter exec node --env-file=.env.staging --import tsx src/index.ts
   ```

   home-manager モジュールは home-reporter を1つだけ定義するため、既存の home-manager 節の例では2インスタンス目を設定できません。

**注意:** 本番 home-reporter は本番 API のまま維持してください。唯一の home-reporter を staging API 向けに切り替えると、本番 API が読む namespace への書き込みが止まります。生存記録は TTL（既定 600 秒、`LIVENESS_TTL_SECONDS` で変更可、home-manager では `ttlSeconds`）で失効します。配信 URL の値には TTL がありませんが、生存記録がない間は API が null を返します。

`[env.staging]` は `main` や `compatibility_date`、`routes` などトップレベルの設定を継承しますが、`kv_namespaces` や `vars` などの binding は継承されないため明示的に書く必要があります。`routes = []` は、将来本番に custom domain を追加したときに staging が同じ route を引き継がないようにするための設定です。詳しくは [Wrangler の設定](https://developers.cloudflare.com/workers/wrangler/configuration/#environments) を参照してください。

