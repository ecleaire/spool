# SPOOL 共同作業メモ

## 最新の公開経路

ユーザーの指定により、公開先は GitHub Pages (`https://ecleaire.github.io/spool/`)。main への通常pushで、テスト・ビルドを通した `out/` が自動公開される。公開設定は `.github/workflows/pages.yml`、認証の戻り先は `online/GITHUB-PAGES.md` を参照。旧Sites版は保持しており、通常更新の公開先には使わない。以降の旧公開準備・未公開の記載は過去の経緯。

## 2026-12-04 イベント編集権限とパスワード

イベント管理画面の「編集権限」で、Administrator は一般会員の編集可否と、共通の編集用パスワード（1〜3個）を変更できる。従来の会員は初期状態で編集可。管理者はパスワード不要。一般会員の保存ではパスワードと最新の編集権限を再確認する。

Pages と合わせて、下記の手順で本番の spool-events を更新する。既存のイベント用テーブルと管理者向けアカウント一覧 RPC（get_spool_accounts）を使用する。PC と端末では、管理者による編集権限の取り消し、再付与、パスワード変更後の一般会員の保存をテスト作品で確認する。

## 2026-12-03 イベント作品の共同編集・実機確認の引き継ぎ

担当チャットは「フィラメント管理サイトを作成」（`01a19604-7c0d-7391-8c97-52f8989696c2`）。対象は公開済みの応募作品。一般会員も別の投稿者の作品を編集でき、非公開化・削除・管理画面は管理者に限定する。

1. GitHub Pages は main から自動公開される。Supabase の API は別途デプロイが必要。このクラウド環境は Supabase CLI 未ログイン。プロジェクトにデプロイ権限がある端末で main を取得し、リポジトリ直下で次を実行する。

   ```sh
   git pull --ff-only origin main
   npx --yes supabase functions deploy spool-events --remote=mtfmamufpaqpwsuiccoz --use-api --no-verify-jwt
   ```

2. PC の Chrome または Edge で一般会員として SPOOL 本体にログインし、「イベント」から入る。別のアカウントが用意したテスト作品で「作品の管理」→「作品を編集」を開き、一言を変更して保存する。再読み込み後の一言と、投稿日時・リアクション数が維持されることを確認する。
3. iPhone の Safari と Android の Chrome でも同じ入口から編集する。ソフトキーボード表示時に保存ボタンが押せること、写真の差し替えと保存完了までの操作ロックを確認する。
4. イベント URL を直接開いたゲストには編集ボタンが出ず、閲覧・リアクションができることを確認する。一般会員には非公開化・管理画面が出ず、管理者には表示されることを確認する。
5. 実機検証には変更してよいテスト作品を使う。結果は端末・ブラウザー、アクセス経路、アカウント種別と一緒に記録する。

## 共通の作業対象

- リポジトリ: https://github.com/ecleaire/spool
- ローカル統合チャット: `01a19604-7c0d-7391-8c97-52f8989696c2`
- クラウド環境確認チャット: `01a19bad-ca0a-7327-992a-1869d2997089`（spoolをセットアップ）
- ローカル作業場所: `C:/Users/echo0/Documents/ChatGPT/創作/spool-manager`
- クラウド側のチェックアウト: `/workspace/spool`

両環境のフォルダーは別物です。GitHubを介して同じソースを取得します。
Gitへの同期はソースのみです。ブラウザー内の在庫・画像・予約などのユーザーデータは、JSONで別管理します。

## セットアップ

```sh
node --version
node build-offline.mjs
node tests/offline.test.mjs
```

Node.js 22以降が必要です。npm installは不要です。
開発用HTTPプレビューは `node preview.mjs`。既定は127.0.0.1:48371です。
クラウド環境で必要な場合のみ、その環境のルールに従ってHOST・PORTを指定してください。

```sh
HOST=0.0.0.0 PORT=5173 node preview.mjs
```

通常のローカル利用は、生成した単体HTMLをブラウザーで開くだけです。

## ファイルの担当

ローカル統合側が、以下のUIとライブラリを仕上げています。

- `public/inventory.html` / `public/style.css`: ワークスペース・保存導線・予約の表／カード
- `public/reservations.js`: 予約の表示・絞り込み・期限表示・登録／編集
- `public/app.js` / `public/elegoo-library.js`: ELEGOOの商品・色・画像の選択
- `public/offline.js`: JSON保存・復元・単体HTMLの書き出し

初期取り込み後、クラウド側はセットアップ確認とレビューから開始します。
変更が必要な場合は `collab/cloud-setup` 等のブランチにし、同じファイルの並行編集を避けます。
修正内容・確認したテスト・未確認点を共有し、担当を決めてmainへの反映と公開を行います。ユーザーの明示依頼により、クラウド側チャットもSites公開・更新を担当できます。

## 公開と配布

- 既存の公開先: https://spool-filament-studio.echo0607chiaki.chatgpt.site/
- 既存Site: `appgprj_6ae6eac9628481918eb60b8004f36986`
- Siteの新規作成や共有範囲の変更は不要です。
- Sites向けの保存・公開はローカル／クラウドの作業担当が行えます。公式Sitesスキルと正規ツールの利用可能性を各環境で確認し、認証用の値はGitに置きません。
- `.openai/hosting.json` は既存Siteの識別子です。別のSiteの識別子へ置き換えないでください。
- 入口はユーザー承認済みの `public`、データはGoogleログイン＋Supabase認可で保護。公開には `save_site_version` → `deploy_site_version` を使います。
- クラウド側への公開・更新スキル設定の依頼は `01a19bad-ca0a-7327-992a-1869d2997089` へ送信済み。設定手順だけでAPI権限を付与できたとは判断せず、スキル／ツール／環境設定の実際の状態を確認します。

## 現在含まれる機能

- 商品画像付きのフィラメント在庫、残量記録、検索・絞り込み、一括追加／削除と復元
- HEX直接入力、商品別の色プリセット、Bambu Lab公式色
- ELEGOO PLA／Matte／Silk／Translucent、4系統46色、商品画像と公式販売ページ
- ワークスペースの「印刷予約」、登録フォーム、個別編集、印刷済み／印刷予定／未定
- デスクトップ予約表、モバイル予約カード、状態別タブ、期限間近・超過の区別
- オフライン単体HTML、JSONによるデータ引き継ぎ、ファイル上書き競合の検出

## クラウド側の追加実装（未公開）

ユーザーの追加依頼で `collab/online-libraries` に実装中。GitHubへのcommit/pushやSites公開は行っていません。

- `public/reservations.js` / `public/inventory.html` / `public/style.css`: 予約のローカル／共有フォルダー／HTTPS関連ファイル。
- `tools/bambu-bridge/`: Windowsの任意導入ツール。Bambu Studio実機確認は未実施。
- `online/`: Googleログイン、個人・共有ライブラリ、JSON移行、競合保存、非公開のオンライン添付。
- `supabase/schema.sql`: 新規Supabaseプロジェクト用の認可と保存スキーマ。Google認証、SQL適用、実接続はユーザー設定が必要。
- オンライン版の出力は `online-dist/`。既存 `.openai/hosting.json` は変更していません。

公開前に `online/README.md` の実接続チェックを実施してください。オフラインJSON出力にオンラインStorageのファイル本体は含まれません。

## ローカル統合側のオンライン公開準備

- ユーザーの許可により24ファイルの差分を取り込み済み。SupabaseのSQL適用・初期メール許可・Google設定・URL設定はユーザーが実施。
- 公開認証設定の読み取りでGoogle provider有効を確認。実アカウントでのOAuth、招待、Storage取得は未確認。
- オンラインビルドは `online-dist/` と公開用 `out/`。既存Siteの静的配信先は `out/`。
- サイトの `offline.html` から従来の在庫を引き続き開ける。オンラインへユーザーデータを自動転送しない。
- ローカルでオフライン互換性、SQL権限、競合保存テストに成功。ブラウザーテストはChrome（Linux既定Chromium、任意で `SPOOL_CHROMIUM_PATH`）を使用。
