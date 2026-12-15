# SPOOL イベントの本番接続

作品投稿・一覧・3D表示は GitHub Pages の `/spool/event/index.html`、作品と公開状態は Supabase の `spool_event_records`、写真とモデルは非公開バケット `spool-event-files` に保存する。イベントはライブラリをまたぐ企画で、公開作品は未登録でも閲覧・リアクションできる。未登録のリアクションはブラウザー単位で数える。SPOOLの利用許可があるアカウントは投稿でき、公開された応募作品を投稿者にかかわらず編集できる。編集後も投稿者と作成日時を保持する。非公開作品とそのファイルはサービス管理者だけが閲覧できる。

## 初回の有効化

1. 本番プロジェクトの SQL Editor で [event-submissions.sql](../../supabase/event-submissions.sql) を実行する。既存の利用許可関数 `spool_allowed()` と管理者判定関数 `spool_is_admin()` を使用する。
2. Supabase の Storage 設定で S3 互換接続用のアクセスキーを発行する。その画面の region と合わせ、Edge Function の Secrets に `EVENT_S3_REGION`、`EVENT_S3_ACCESS_KEY_ID`、`EVENT_S3_SECRET_ACCESS_KEY` を登録する。このキーはプロジェクトのストレージへの強い権限を持つため、サーバー側だけに保管する。AWS アカウントの作成は不要。
3. 認証済みの Supabase CLI からリポジトリのルートで次を実行する。

   ```sh
   supabase functions deploy spool-events --project-ref mtfmamufpaqpwsuiccoz --no-verify-jwt
   ```

   関数内でリクエストごとに Supabase Auth のユーザーと両方の権限関数を確認する。プリフライトは認証不要。既存SPOOLと同じセッションを利用する。ログイン情報をURLに載せない。

4. 同じコードの Pages 配信後、受付が有効な環境で、許可アカウントでSPOOLにログインし、メイン画面の「イベント」から開く。この入口では再読み込み後も同じアカウントを使用する。イベントのURLを直接開くと、ログイン情報が保存されていてもゲストとして閲覧できる。小さな作品の投稿、一覧・画像・3D表示、非公開切替後の一般参加者と管理者の見え方を確認する。大きなモデルの分割保存は8 MiBを超えるサンプルでも確認する。実際のファイル上限は Supabase プロジェクトの Storage 設定にも依存する。
5. GitHub Actions のリポジトリ変数 `SPOOL_EVENT_ENABLED` を `true` にして Publish SPOOL を再実行すると、「イベント」タブから作品の投稿と閲覧ができる。未設定も受付を有効にする。明示的に false を指定すると同じタブからイベント案内・作品一覧の公開予定・投稿フォームの見本を表示する。アクセス権限は Edge Function が判定する。

## 配布物とローカル検証

`release/` は受領した spool-event-production-integration-20261125.zip の静的配布物。Edge Function の release.mjs は同じ配布物のAPI本体から重複する静的アセットを除いたもの。既存の投稿、管理、分割アップロード、3D表示の実装を使う。ビルド時にイベントページ専用のログインと通信を接続する。Cloudflare 用PRのオリジン変数とCookie引き渡しは使用しない。

```sh
npm ci --prefix online
node build-offline.mjs
SPOOL_EVENT_ENABLED=true node online/build.mjs
node tests/online/event-submissions.test.mjs
node tests/online/event-browser.test.mjs
cd supabase/functions/spool-events
deno check --config deno.json index.ts
```

Storage の S3 署名、読み書き、分割アップロードの確認には、上記と同じディレクトリで次を実行する。接続先はローカルの模擬エンドポイント。

```sh
deno run --config deno.json --allow-net=127.0.0.1 --allow-env --allow-read ../../../tests/online/event-storage.deno.ts
```

### リアクション無制限の限定リンク

GitHub Pages と Supabase Edge Function `spool-events` の両方に反映後、Administrator がイベント管理画面の「応募受付・リアクション・受賞作品」で「リアクション無制限の共有リンクを表示」を押すと、共有用の URL が表示されます。リンク全体をコピーしてください。再表示しても同じ URL です。

リンクを受け取った人はゲストとして参加します。専用ページのリアクションは通常ページと同じ作品の件数に加算され、通常ページでの連打回数やクールタイムには影響しません。

## クリスマス会場抽選の公開手順

- 既存のイベント用データベース、Edge Function、GitHub Pages を使います。追加のテーブルや公開用の鍵は不要です。先に同じ版の spool-events を更新し、その後に Pages を更新してください。イベントの表示設定 SPOOL_EVENT_ENABLED が false になっていないことを確認します。
- 受付の初期値は停止です。Administrator が SPOOL からイベントを開き、応募作品の見出しの下にある「会場抽選の設定」を選びます。最初は停止したまま保存し、会場専用リンクを発行してください。リンク末尾の # 以降も必要です。
- 会場リンクは参加用です。画像に表示されたテスト用 URL や単体 HTML は利用しません。リンクを知る人は会場の外からでも開けます。リンクを再発行した場合、古いリンクは次の照会時に失効します。配布物も更新してください。
- 景品総数はイベント全体、毎時の上限は日本時間の毎時00分から次の正時までです。時間枠は開始を含み終了を含みません。時間枠を登録した場合は枠内のみ抽選でき、確率には枠の値が使われます。確率0％でも抽選回数を消費するため、休止には受付停止を使います。
- 会場ページから同じブラウザーで作品を開き、当日2作品以上に合計10回のリアクションが保存されると、開いている作品の上に抽選画面が表示されます。「回す」で抽選を開始し、閉じると元の作品に戻ります。初回のはずれの後も新たに2作品以上、合計10回が必要です。1ブラウザーにつき1日最大2回、当選時はその日終了です。別の端末・別ブラウザー・保存データの削除までは識別できません。更新前の古いリアクションには抽選用の記録がありません。
- 当選時に景品を確保します。先生は当日の当選番号を確認し、引き渡し時に「受け取った」から2回の確認を済ませ、受取済みの表示を確認してください。受け取りは参加者の端末で記録します。先生の認証やスクリーンショットの真偽判定はありません。日本時間の午前0時を過ぎると前日の当選画面は開けません。
- 通信が途切れた場合は同じブラウザーで更新し、当選・受取状態を確認してください。トラブル時は管理画面で受付を止めます。停止中でも当日分の受け取りは可能です。集計は「集計を更新」で読み直します。

### 公開前の確認

1. node tests/online/lottery.test.mjs で上限、再挑戦、同時更新、日付切替を確認します。
2. SPOOL_CHROMIUM_PATH にテスト用ブラウザーの実行パスを設定して node tests/online/lottery-browser.test.mjs を実行します。ローカルの試験用データで作品への10回の反応、抽選、再表示、2タブでの受け取りを確認します。
3. 本番反映後、受付停止のまま管理者と非ログインの2種類で表示を確認します。iPhone Safari と Android Chrome で会場リンクから作品一覧に進み、元のページへ戻れることを確認してから受付を開始します。
