# REAL RACING

ブラウザで遊べるレースゲーム。three.jsで描画し、車両物理は1 kHzの固定ステップで計算します。

**[ブラウザで遊ぶ](https://shafuneko.github.io/race/)**

## 遊び方

モード → コース → 車両を選び、出走します。コースのプレビューは軽量な2D図です。走行エンジン、対象コース、車両は出走時に読み込みます。

- **レース**：CPUと対戦。相手の台数、強さ、周回数、スタート位置を設定できます。峠は片道1本です。
- **タイムアタック**：一人で走り、自己ベストやゴーストに挑戦します。

コースは全15本。SUGO、鈴鹿（フル／東）、筑波（既存レイアウト／コース1000）、榛名山（下り／上り）のほか、架空コースもあります。車両はKAZE GT、720S、シルビア S15、86 GTの4台です。

| キーボードの初期設定 | 操作 |
| --- | --- |
| 矢印キー／WASD | ステア、アクセル、ブレーキ |
| Space | サイドブレーキ |
| E／Q | シフトアップ／ダウン |
| C／V | カメラ切り替え／後方確認 |
| Enter／Esc | クイックリトライ／ポーズ |

標準マッピングのゲームパッドとタッチ操作にも対応。スマートフォンでは縦向きでも出走条件を選べます。走行時は横向きにしてください。操作割り当てや車両設定は、走行中のポーズメニューから変更できます。

## ローカルで起動

Node.js 22（CIと同じメジャーバージョン）とBashでビルドし、Python 3でローカル配信します。WindowsではGit Bashから実行します。

```sh
npm ci
bash build.sh
python3 -m http.server 8081 --bind 127.0.0.1 --directory dist
```

Windowsで `python3` が見つからない場合は `py -3` に置き換えてください。[localhost:8081](http://localhost:8081) を開きます。ビルド先は `dist/`。ゲームをビルドして遊ぶだけなら、地図データを取得し直す必要はありません。

主な開発用ディレクトリ：

- `src/sim/`：車両、タイヤ、コース、AI、計時
- `src/game/`：出走画面、描画、HUD、入力、音
- `src/data/courses/`・`assets/`：コースデータ、車両モデル、峠の地形
- `pipeline/courses/`：コースデータの生成用スクリプト

## 検証と実験版

テストはNode.jsで個別に実行します。継続的に実行する項目は[CI設定](.github/workflows/ci-pages.yml)を参照。

```sh
node test/r44-contact.mjs    # タイヤ接触
node test/r44-numerics.mjs   # 数値回帰
node test/course-ground.mjs  # 路面と周辺地形
```

[R5タイヤ実験版](https://shafuneko.github.io/race/r5-preview/) は通常版とは別に配信され、セーブ領域も分かれています。[比較用の旧グリップ設定](https://shafuneko.github.io/race/r5-preview/?tire=legacy)と[実験の詳細](docs/R5_PREVIEW.md)があります。

## コースデータの出典

実在コースは地図データからの近似で、測量データを再現したものではありません。中心線は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、標高は[国土地理院の標高タイル](https://maps.gsi.go.jp/development/ichiran.html)を使用しています。出典と再生成の例は[筑波コース1000](docs/TSUKUBA_1000.md)を参照。
