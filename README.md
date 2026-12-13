# Physics R2 — 開発用検証版

R1から車両物理・操作補助の正常化を開始。詳細は `docs/r2/REPORT.md`。ブラウザ実走は未検証。R1のZIPを保持してください。

Windows (Git Bash):
```bash
npm ci
bash build.sh
npx --yes http-server dist -p 8081
```
Chrome/Edgeで http://localhost:8081 を開く（R1と別ポートにして保存データを分離）。

テスト: `node test/r2-invariants.mjs`、`node test/r2-recovery.mjs`。旧R1との完全一致テストはR2の合格基準ではありません。

# REAL RACING — 開発用ソース

ブラウザで動くリアル挙動レースゲーム（three.js、1 kHz 物理）。

## 構成
| パス | 中身 |
|---|---|
| `src/sim/` | 物理（車・タイヤ・熱・コース・AI・計時・レース） |
| `src/game/` | 描画・HUD・音・入力・UI・メイン |
| `src/data/courses/` | 実在コースのレイアウト（OSM＋国土地理院DEMから生成） |
| `assets/` | 車モデル（GLB を base64 JSON 化）、峠の地形グリッド |
| `city/` | 首都高C1背景用の PLATEAU 建物・地面データ |
| `test/` | 物理の検証スクリプト（node で実行） |
| `pipeline/courses/` | 実在コース生成（Python：OSM取得・DEM・峠） |
| `pipeline/shots/` | ブラウザでのスクリーンショット確認（Playwright） |
| `tools/` | 架空コースの設計ツール |

## ビルド
```
npm install
./build.sh          # dist/ に選択画面・走行用チャンク・コース別データを出力
```
`dist/` を静的サーバーで配信して `index.html` を開く。モード → コース → 車両を選ぶと、出走時に走行エンジン・対象コースと車両を読み込む。ホームのシルエットはビルド時に生成される軽量な2Dデータ。

## 主なテスト
```
node test/audit.mjs            # 挙動の総合監査（全車・13場面、異常を FLAGS に出力）
node test/review.mjs           # 0-100、制動、横G、アンダーステア勾配など（CAR=TOY_86）
node test/kbdlap.mjs           # キーボード操作の模擬ラップ（CAR=…）
node test/drift.mjs            # ドリフト保持（INERT=0.3 で慣性ドリフト）
node test/hairpin.mjs          # ヘアピン進入
node test/airace.mjs           # AI レース（COURSE=haruna など）
node test/sprint.mjs           # 峠（片道）の AI 走行
```

## コース生成（Python 3、numpy / scipy）
- [筑波コース1000のデータ出典と再生成手順](docs/TSUKUBA_1000.md)

`pipeline/courses/touge.py` が峠、`build.py` がサーキット・C1 を生成。OSM と国土地理院タイルのキャッシュ（数百MB）は同梱していないので、初回実行時にダウンロードされます。

## R4.2
ドリフト用TC DRIFTを追加。詳細は docs/r42/README.md を参照。
