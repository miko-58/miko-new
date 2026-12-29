# ヒーローの位置情報の有効期限

- 座標は heroLocations/{uid}、更新通知用の時刻は heroPresence/{uid} に同時保存する。位置は丸めていない。ログインした利用者は通知用の UID と時刻を削除まで閲覧できる。
- 更新から5分で座標の新規取得を拒否する。地図と一覧は端末時刻で表示を終了する。取得済みの座標を他人の端末から強制消去することはできない。
- 静止中はアプリが表示されていれば2分おきに再測位する。移動時は15m以上かつ前回送信から15秒以上で更新する。位置取得に失敗したときは期限を延長しない。
- ログアウトと市民への変更では座標と通知を同時に削除する。ログアウトでは削除を最大5秒待ち、失敗時もログアウトし、削除を確認できなかったことを警告する。市民への変更は失敗時に再試行する。別端末でヒーローとして活動中なら再度送信されることがある。
- 毎日 UTC 15時台（日本時間0時台）の実行時点で更新から15分以上の座標と通知を100件ずつ削除する。15分での削除は保証されない。失敗時は次の成功まで残る。

## ローカルでの確認

Java 21 を使える環境で、リポジトリ直下から以下を別々のターミナルで起動する。

```sh
node_modules/.bin/firebase emulators:start --only auth,firestore --project demo-nearu-local --config firebase.local.json
npm run dev --workspace=frontend -- --config vite.emulator.config.ts
```

http://127.0.0.1:5174/ で架空のアカウントを作成し、マイページでヒーローに切り替える。共有の許可・拒否、停止、再開、ログアウトを確認する。通常の5173番は実際のFirebaseに接続する。エミュレーター用サーバーは写真APIを転送しない。

## 公開前の確認

1. Java と Firestore エミュレーターのある開発環境で次のテストを通す。
2. 旧クライアントの書き込みを止めるため firebase/firestore.rules を反映する。旧プロフィールに座標が残っている間は他の利用者からの読み取りを拒否するため、切り替えはメンテナンス中に行う。
3. 別途承認を得て、既存 userProfiles の heroLocation と heroLocationUpdatedAt の2フィールドのみを削除する。旧座標を新しい現在地としてコピーしない。再ログイン時にも旧フィールドを削除する。休眠アカウントの旧座標は日次処理の対象外。
4. Vercel のルートを frontend とする構成で、既存の Firebase Admin 環境変数に加え、推測困難な CRON_SECRET を Production に設定する。クライアントには渡さない。設定後にデプロイする。
5. Vercel の Cron Jobs に /api/cleanup-locations が表示されること、実行ログが成功することを確認する。検証用アカウントで期限切れ、再測位、ログアウト、市民への切り替えを確認する。読み書き・削除の無料枠を監視する。

```sh
node --test tests/locationTimeout.test.mjs tests/locationCleanup.test.mjs
node_modules/.bin/firebase emulators:exec --only firestore --project demo-nearu-participation --config firebase.test.json "node --test --test-concurrency=1 tests/locationRules.test.mjs tests/directChat.test.mjs tests/helpParticipation.test.mjs"
```
