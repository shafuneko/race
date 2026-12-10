# REAL RACING | 04 アーキテクチャ・リファクタリング計画書

> v0.2補足: 元ソース `real-racing-source.zip` を入手済み。現行構造・識別子・試験結果・移行順序は `00_SOURCE_REVIEW.md` を優先する。本資料のモデル仕様・設計案は引き続き暫定。旧バンドル名は履歴として保持。


版0.1・提案仕様。01監査→02物理→03入力支援の設計審査を経て着手。現行ZIPを変更するものではない。

## 1. 最初の重大な制約
現行は約2MBのminify済み配布バンドル（`game.js`）とHTMLおよびアセット。元の非圧縮ソース、package.json、ビルド設定、ソースマップが見当たらない。ライブラリもバンドル内部に混在する。可能なら元プロジェクトを入手するのが最優先。入手できない場合は、構文解析（AST）を利用して識別子と依存グラフを特定し、元バンドルの実行基準を保持しながら移植する。単純な正規表現分割、難読化名の一括置換は禁止。アセット/依存ライブラリのライセンス・再配布条件も確認する。

## 2. 目標構造（初期は過剰分割を避ける）
```
REAL-RACING/
  docs/                # この4資料、ADR、検証記録
  legacy/              # 変更しない配布版・基準ビルド
  src/
    app/               # composition root, startup, settings
    core/              # fixed clock, game loop, lifecycle
    math/              # vec/quaternion, scalar, integration
    physics/           # 独立コア
      vehicle.js       # step, state, forces
      tire.js          # force/relaxation/thermal
      suspension.js    # wheel vertical, spring, damper, ARB
      powertrain.js    # engine/clutch/gear/diff/wheel dynamics
      brakes.js        # torque/thermal
      contact.js       # road contact/collision
      aero.js
    control/           # ABS/TCS/ESC/AT, torque arbitration
    input/             # devices, normalized input, shaping
    assist/            # intent, steer assist, drift recovery
    world/             # surface query, track, AI/race world
    camera/            # chase/cockpit, smoothing
    render/            # renderer, model, track meshes
    effects/           # smoke, skid marks, postprocessing
    audio/             # engine/tire/exhaust
    ui/                # HUD/menu/touch controls
    telemetry/         # snapshots, recorder, replay
  data/                # vehicle/tire/setup/surface
  assets/              # 既存アセット（移行時URL互換維持）
  tests/               # unit, scenario, regression, browser
  tools/               # telemetry analysis, headless runner
  index.html
  package.json         # 元プロジェクト確認後、再現可能なビルド
```
1機能1ファイルを絶対ルールにしない。凝集度・独立テスト可能性・依存方向を優先。大きくなったサブモデルのみディレクトリ化する。

## 3. 依存関係のルール
`app/core`が各モジュールを組み合わせる。`physics`はmathと明示されたデータ/World interfaceのみ参照。`input`はブラウザAPIを使えるがphysicsを変更しない。`assist/control`はread-only snapshotと入力を受け、commandを返す。`world`が路面問い合わせと接触候補を提供し、衝突応答は物理側。AIも同一物理・同一命令API。`render/camera/audio/effects/ui`はsnapshotとeventsを参照し、物理の内部stateへ書込禁止。UI設定変更はappの明示的なコマンド経由。循環import禁止。モジュールロード時のDOM登録・共有可変グローバル・暗黙シングルトンを減らす。`physics`のimport graphを自動検査し、Node環境でDOMなし実行可能にする。

## 4. 現行識別子と移行先
| 現行 | 移行候補 | 注意 |
|---|---|---|
| `g2`, `x9`, `Wn`, `Ep` | math / tire / curve | 使用箇所の全数調査、他ライブラリ同名区別 |
| `J5`, `y9`, `w9` | tire / tire thermal / brake thermal | 圧力等の修正は分割後 |
| `qn`, `t6.setSpec/reset/step` | suspension / vehicle | qnは車輪状態。step内の共有scratch・評価順を保持 |
| `t6._drivetrain`, `_autoGearbox` | powertrain / control AT | TCS/ABS/ATの埋込みをまず互換adapterで保存、後に分離 |
| `t6.step`のdriftAssist、`R9.apply` | legacy assist → assist/input | 最初の分割では挙動維持。新制御で置換後に旧処理削除 |
| `Bo`, `Lo`, `M9`, `t6._walls` | contact | AI/プレイヤー補正を基準版では保存 |
| `C4`, `_t`, `S9`, `Zn` | data / vehicle factory / setup schema | UI範囲・保存設定・生成式を保持、JSON化は別コミット |
| `Xo`, `jo`, `Sa`, `p6`, `V1` | world/surface / settings | 共有係数とスタイル設定の暗黙依存を記録 |
| `R9`, `Vp` | input / assist | raw/f/analog・touch・pad・keyboard・アクションを分離 |
| `C9`, `Xt`, `j9` | core / world | 固定step 1ms、AI、レース、ゴースト、時間処理を保全 |
| `G2`, `T1`, `ke`, `w2`等 | composition root | 参照グラフで所有権を確認。記号の意味を追加確認 |

カメラ・音響・描画系の全識別子マッピングは未完了。物理と入力の優先抽出後、render側を追加監査する。元ソース取得で大幅に変わり得る。

## 5. 実行計画とゲート
| 段階 | 作業 | 完了条件 |
|---|---|---|
| R0 保存 | ZIP/バンドルSHA、元ソース探索、依存/アセット調査、再現用の実行手順 | legacy起動、既存セーブ/コース/車種を確認 |
| R1 基準 | 固定stepで実入力を収集、headless harness、スナップショットとテレメトリ追加（旧版の数式は変更しない） | 静止/加減速/旋回/ドリフト/衝突の記録と再生が可能 |
| R2 抽出 | math、tire、brakes、vehicle state、surface interface、powertrain順に1機能ずつ抽出 | 各コミットでgolden test、描画なしで単独実行 |
| R3 境界 | input/assist/controlを互換adapter経由で抽出、core/AI/render等から内部state参照を縮小 | 基準挙動維持、physics独立、依存グラフ検査 |
| R4 改修 | P01–P26のうち確定した境界/数式問題を一件ずつ修正。新RAWを作る | 各変更に試験・理由・前後比較、02の受入試験 |
| R5 操作支援 | デバイス入力整形、操舵、回復、ECU調停を03に基づいて追加 | 3デバイスで操作性試験。直進復帰と切替双方が成立 |
| R6 校正 | 車種別データ/タイヤ/セットアップ/路面、実車資料と照合 | 純正・改造・架空を識別。測定条件と近似を記録 |
| R7 演出 | カメラ/音響/振動/煙/視覚を物理snapshotから駆動 | 表示FPSと物理stepの独立、支援に頼らず限界を認知可能 |
| R8 性能 | スマホ・PC実機プロファイル、ボトルネック特定、実行基盤の判断 | 計測に基づくJS/WASM/Unityの選定ADR |

R2/R3は数式・演算順序・既存パラメータを変更しない。例外は起動不能など最低限の修正のみ、理由と差分記録。R4から物理挙動の意図的変更を認める。Gitで段階ごとにコミットし、問題発生時にロールバック可能にする。既存セーブ・アセットURL・コース・AI・タイミング・ゴーストとの互換性をテスト。新旧物理で旧ゴーストが比較不能になれば物理バージョンを付けて区別。

## 6. テスト/計測
headless runnerに固定初期状態、シード（必要な箇所）、記録された入力列、平坦路面fixtureを渡す。R1で同一ビルド2回の再現性をまず測定。R2/R3の目標は同一ランタイム・同じstep順でbit一致、難しければ最小の許容差を根拠とともに設定（例: 短時間で位置1e−6m等は初期候補）。長時間の非線形発散は最初の差異tickで特定。R4以降は新しい物理目標のテストと旧goldenの差分報告を分ける。

最低限のデバッグ画面: 4輪Fz、スリップ率/角、タイヤ力、車体β/r、原入力と最終舵角、制御状態、G-G、エンジン/クラッチ/LSD、路面、dtとstep数、破棄時間。ログschemaに車両/セット/物理バージョン、dt、単位、試験ID、入力列を付与。CSVの取得と再生を先に作る。ブラウザE2Eではフォーカス喪失、touchcancel、pad接続/切断、設定変更、リセット、FPS変化をテスト。

## 7. 演出層の要件
カメラは描画側の補間済みsnapshotを参照。車体向きと速度方向の混合はドリフトの可視化を助けるが車両に影響させない。横G/縦G/ロール/ピッチによるカメラ変位を滑らかにし、プレイヤーが向きと進行方向を誤解しない設計にする。タイヤ音・煙は各輪のスリップ/散逸仕事/利用率から生成し、車体βだけでONにしない。音・振動は限界の予兆を伝える。端末の視認性/酔い/負荷を考慮して各効果を調整可。カメラの詳細仕様はR7で策定。

## 8. WASM/Unity意思決定
当面はJSで独立コアを完成する。WASMはCPU物理演算がボトルネックと計測された場合に試作。C++/Rust等への移植はインターフェース・SI単位・固定step・テスト資産を共有し、JS/WASM間の呼出し/コピーをstepごとに最小化（バッチ/連続メモリ）。描画が律速ならWASM化では改善しない。Unityはネイティブ配布や高度な制作ツール/描画が要求になった段階で比較。C#またはネイティブプラグイン等で独自物理を保持する場合、Unityの座標系・衝突・時間・描画補間との統合を検証。標準WheelColliderへの安易な置換は別モデル採用として審査する。

実機計測: PC Chrome、Android Chrome、iOS Safari（実機を確保してから）。1車/複数AI、峠/市街/サーキット、通常/煙、P50/P95フレーム時間、物理step時間、描画時間、メモリ、発熱、入力遅延、長時間安定性を記録。暫定目標60fps（16.67ms/フレーム）、低性能端末30fps。機種ごとの目標は未決定。物理dtは描画品質設定で変更しない。プラットフォーム別配布条件は移行時に再確認する。

## 9. 設計審査と着手判断
必須決定: 元ソースの有無、対象端末の下限、純正/改造車の扱い、既存設定・ゴースト互換性、開発用RAWと一般向けOFFの定義。既定は自由走行、操作デバイス3種類、共通物理、既存資産維持。未決定事項はADRに残す。開発AIへの制約: 物理を書き換えるアシストを禁止、仕様の変更は根拠と試験を要求、未計測の値を実車値と称さない、分割と挙動改修を同時にしない。
