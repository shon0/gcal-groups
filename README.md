# gcal-groups

Googleカレンダー（calendar.google.com）の左の欄の「他のカレンダー」を、事前に作ったグループ（例: 開発チーム、PMチーム）で切り替える Chrome 拡張機能です。グループを選ぶと、そのグループの人と自分のカレンダーだけが表示されます。

- 仕様: [docs/spec.md](docs/spec.md)
- 読めるのは calendar.google.com の画面だけです。外部への通信はしません。予定の中身は読まず、左の欄のカレンダーの名前とチェックだけを扱います
- グループは、そのPCのChromeの中（`chrome.storage.local`）だけに保存します。同期も共有もしません

## zip の手に入れ方

次のどちらかで `gcal-groups-<版>.zip`（例: `gcal-groups-0.1.0.zip`）を手に入れます。

### A. GitHub Actions の成果物（Artifacts）から取る

ワークフロー「CI」が、PR と main への push のたびに zip を作り、成果物 `gcal-groups-zip` として置いています。

- リポジトリは非公開なので、取れるのはこのリポジトリに入れる人だけです
- 成果物は 90 日で消えます。消えていたら、新しい実行から取るか、B の方法で作ります
- 正式に使うものは、main ブランチの成功した実行から取ってください（PR の実行の zip は、レビュー前の変更を含みます）

画面で取る:

1. リポジトリの **Actions** タブを開き、左の一覧から **CI** を選ぶ
2. 取りたい実行（main ブランチで、緑のチェックが付いたもの）を押す
3. 実行のページの下にある **Artifacts** から `gcal-groups-zip` を押して落とす
4. 落ちてくる `gcal-groups-zip.zip` は、zip をもう一つの zip で包んだものです。一度展開し、中の `gcal-groups-<版>.zip` を使います

`gh`（GitHub CLI）で取る:

```sh
# main で最後に成功した CI の実行の ID を調べる
gh run list --repo shon0/gcal-groups --workflow CI --branch main --status success --limit 1

# 成果物を落とす（<実行の ID> は上で出た ID。gcal-groups-zip/ に gcal-groups-<版>.zip ができる）
gh run download <実行の ID> --repo shon0/gcal-groups --name gcal-groups-zip --dir gcal-groups-zip
```

`gh run download` は外側の zip を自分で展開するので、指定したフォルダに `gcal-groups-<版>.zip` がそのまま出てきます。

### B. 手元で作る

Node.js 26（`.node-version`）と `zip` コマンドが要ります。

```sh
git clone https://github.com/shon0/gcal-groups.git
cd gcal-groups
npm ci
npm run zip   # リポジトリの直下に gcal-groups-<版>.zip ができる
```

## 入れ方

1. 手に入れた `gcal-groups-<版>.zip` を、消さない場所に展開する（展開したフォルダを消すと、拡張機能も動かなくなります）
2. Chrome で `chrome://extensions` を開く
3. 右上の「デベロッパー モード」をオンにする
4. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダ（`manifest.json` があるフォルダ）を選ぶ
5. ツールバーのパズルのアイコンから「カレンダーのグループ切り替え」をピン留めしておくと便利です

新しい版を手に入れたときは、同じフォルダの中身を入れ替えて、`chrome://extensions` でこの拡張機能の再読み込みボタンを押します。作ったグループは残ります。

## 使い方

1. Googleカレンダーを開き、ツールバーのアイコンを押す
2. 「新しいグループ」→ グループ名を入れ、「他のカレンダー」に追加済みの人から選んで保存
3. グループ名を押すと、そのグループの人だけにチェックが付き、ほかの人のチェックが外れます。左のメニューが閉じていれば、拡張機能が開いてから切り替えます（開いたまま残します）。自分のカレンダーは常に表示されます。祝日・誕生日・タスク・共有カレンダーなど、人以外のカレンダーには触りません
4. 「すべて表示」で、自分と「他のカレンダー」の人全員にチェックが付きます

表示の設定は Google 側にも保存されるので、別のPCでカレンダーを開いても、最後に切り替えた状態になっています。

うまくいかないとき:

| 出る文言 | 原因と対処 |
| --- | --- |
| Googleカレンダーを開いてから押してください | 今のタブが Googleカレンダーではありません |
| 見つからなかった人: ○○ | その人が「他のカレンダー」から消えています。その人は飛ばして切り替えます。「編集」から外せます |
| カレンダーの一覧を読めませんでした | 左のメニューが閉じていて自動で開けなかった（手で開いてからもう一度押してください）、拡張機能を入れる前から画面を開いていた（再読み込みしてください）、または Google が画面を作り替えた（拡張機能の直しが要ります） |

## 人の見分け方

人はカレンダー ID（メールアドレス）で覚えます。左の欄の各カレンダーの要素にある `data-id` 属性（カレンダー ID を base64 にしたもの）から読み取ります。名前が変わっても同じ人として見つかります。名前は画面の表示と「見つからなかった人」の文言にだけ使います。

## 開発

Node.js 26 を使います（`.node-version`）。

```sh
npm ci
npm test          # 単体テストと、左の欄を模した画面での流れのテスト（vitest + jsdom）
npm run typecheck
npm run build     # dist/ に拡張機能を組み立てる
npm run zip       # build して gcal-groups-<版>.zip を作る（Chrome に入れるのはこの zip）
```

### アイコン

元の絵は `assets/icon.svg` です。絵を変えたら、次で `src/icons/icon-{16,32,48,128}.png` を作り直し、SVG と PNG を一緒にコミットします。

```sh
npm run icons     # assets/icon.svg から 16・32・48・128 px の PNG を作る（@resvg/resvg-js を使う）
```

PNG は `npm run build` で `dist/icons/` にコピーされ、zip にも入ります。PNG が SVG から作り直したものと違うと、`npm test` が落ちます（作り直し忘れの検出）。16 px でも見分けられるよう、細い線や文字は使わず、太い形と強い明暗だけで描いてください。

開発中は `dist/` を「パッケージ化されていない拡張機能を読み込む」で読み込み、`npm run build` のあとに再読み込みします。版は `package.json` の `version` が `manifest.json` に入ります。GitHub Actions でも、PR ごとにテストと zip の作成を回し、zip を成果物として置きます。ウェブストアには載せません。

### 作り

| 場所 | 役割 |
| --- | --- |
| `src/core/plan.ts` | どのチェックを付け外しするかの判定（画面と切り離した純粋な関数） |
| `src/content/sidebar.ts` | 左の欄を読む・押す。Google の画面の作りに依存するのはここだけ |
| `src/content/handler.ts`, `main.ts` | ポップアップからの依頼を受けるコンテンツスクリプト |
| `src/popup/` | ポップアップの画面、保存先、カレンダー画面への依頼 |
| `tests/fixtures/sidebar.ts` | 左の欄を模した画面 |

Google が左の欄の作りを変えたときは、`src/content/sidebar.ts` の冒頭に書いた前提と、`tests/fixtures/sidebar.ts` をあわせて直します。
