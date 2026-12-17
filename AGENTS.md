# AGENTS.md

Googleカレンダーの「他のカレンダー」をグループで切り替える Chrome 拡張機能（Manifest V3）。仕様は [docs/spec.md](docs/spec.md)、入れ方と作りは [README.md](README.md)。

## 境界

- **Google の画面への依存は `src/content/sidebar.ts` に閉じ込める。** 画面の作りが変わったら、`sidebar.ts` 冒頭の前提のコメントと、左の欄を模した `tests/fixtures/sidebar.ts` を同じ変更で直す。ほかのファイルは Google の DOM を知らないままにする。`tests/boundary.test.ts` が、`sidebar.ts` の外で Google の画面を読むコード（`querySelector`、`closest`、`data-id`、`aria-*` など）を見つけると落ちる。調べる範囲と除外の理由は、そのファイルの冒頭にある
- **権限は `storage` と `https://calendar.google.com/*` だけ**（`src/manifest.json`）。通信は拡張機能の中で完結させ、外部へは送らない。左の欄で扱うのはカレンダーの ID・名前・チェックだけで、予定の中身は読まない
- 保存先は `chrome.storage.local`（同期しない）

## テスト

テストは早い段階から厚めに書き、変更と同じコミットに入れる。

- チェックの付け外しの判定は `src/core/plan.ts` の純粋な関数に置き、`tests/plan.test.ts` の単体テストで押さえる（自分、人以外、見つからない人、重複、空のグループ、複数選択の合わせ方など）
- 画面をまたぐ流れ（作成 → 選ぶ（複数）→ 選択を外して全員を表示）は、`tests/flow.test.ts` で模した左の欄を使って確かめる

## コミットの前

開発用の Node.js は 26（`.node-version`）。コミットの前に `npm test` と `npm run typecheck` を通す。

## 仕様と記録

- 仕様の動きを変えたら、`docs/spec.md` を同じ PR で直す
- 設計判断は PR の説明に書く。ADR は置かない

## PR

PR はオーナーのレビューが終わるまでマージしない。
