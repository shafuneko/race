# REAL RACING | v0.2 元ソース再監査・設計更新
2026-12-10 / 設計審査用

## 位置づけ
対象 `real-racing-source.zip` SHA256 `7d64008d255d53b68a6177dc94f39c9fe4843fcfa9b5cd675b5f00b699d77283`。本書はv0.1の4資料に対する優先補足。旧4資料はバンドル監査時の履歴・暫定仕様として保持し、現行構成・識別子・試験結果・移行順序については本書を優先する。全26項目の動的検証を完了したものではない。ゲームコードには変更を加えていない。

## 現状の構造
`src/sim/` は描画から独立したES modules。`world.js` は1ms固定step。`car.js` 845行、`carspec.js` 257行、`tire.js` 67行、`thermal.js` 100行、`world.js` 178行、`collide.js` 91行、`track.js` 492行。`src/game/input.js` 218行、`main.js` 924行、`scene.js` 1151行。`test/` に33本のmjsスクリプト。READMEはesbuildによる配布用ビルドとNode.js試験方法を記載。ルートpackage.jsonのnpm testは未設定のプレースホルダなので、既存試験を直接nodeで実行するか新たなrunnerを設ける。既存ファイル分離は維持し、再構築・全面移植は不要。

## バンドル識別子と元ソース
| v0.1 | 元ソース | 証拠箇所 |
|---|---|---|
| t6 | src/sim/car.js Car | step: 364, 464–511、_drivetrain: 548以降、_autoGearbox:191以降 |
| R9 / Vp | src/game/input.js Controls / ASSIST | 5–13, 162–215 |
| J5 | src/sim/tire.js TireModel | 11–67 |
| y9 | src/sim/thermal.js TireThermal | 15–46 |
| C4 | src/sim/carspec.js buildSpec | 149–184 |
| jo | src/sim/track.js setOffTrack | 95–98 |
| Sa | src/game/main.js offTrackMode | 254,262 |
| Lo | src/sim/collide.js collideCars | 25–80,48 |
| C9 | src/sim/world.js World | DT:9, _guard:115, step:125以降 |
| ゲームループ | src/game/main.js frame | 766–809 |

## 優先課題の再確認
- P01/P02: car.js:364,479–511。_rgInit=0.5、_rgの目標0.85–1.8、abs(beta)>0.85の直接トルク。コメントには「架空の外力なし」とあるが507行で直接ヨートルクを付加。意図と実装が一致しない。
- P03: input.js:183–208。OFFはコメント上も速度感応制限を残す設計。中立では自動舵角なしだが非ゼロ入力は車体状態に依存。バグと断定せず、入力整形OFFと状態依存補助OFFを明確に分離する。
- P04/P05: car.js:208,605–620,656–665,679,705。AT保持、TCS、EBC、ABSにdrifting/driftAssistが波及。493行の86固有目標角下限、491行のアクセル平滑化、input.js:194–208の操舵制御が終了時に競合する仮説。原因確定にはログが必要。
- P06/P12/P14: carspec.js:149–184、cars.js。ブレーキ配分とロール剛性の意味、ばねの車種別校正を分離して評価。
- P07/P08/P09: thermal.js:25、tire.js:48–65。ゲージ圧なら絶対圧変換が必要。純キャンバーで早期return。utilは正規化スリップであって摩擦力利用率ではない。
- P10: car.js:350の離地減衰はstep依存。
- P16/P17: car.js:705,714–716。リア手ブレーキ時にサービスブレーキのABSも実質バイパス。86の特例は独立ECU方針に移す。
- P18: main.js:254,262とtrack.js:95–98。路面摩擦がコーステーマで変化し、共有テーブルを変更する。
- P19: car.js:117–130。履歴初期化に不足候補。Controls.betaSもリセット契約に含める。現象発生は要試験。
- P20: main.js:769,802–805。n>120でaccが負になる潜在バグ。ただしdtは0.1秒に制限され、通常のacc残差では分岐に達しない。通常走行の問題と断定しない。
- P21: collide.js:48。プレイヤーとAIの衝突応答係数が非対称。

## 実行結果（元ソース、Node v22.16.0）
実行コマンド:
```
CAR=TOY_86 node test/review.mjs
CAR=TOY_86,NIS_S15 INERT=0.3 EXIT=1 node test/drift.mjs
```
reviewは86の0–100 6.98s、制動41.8m（実際の開始速度28.5m/s以上、停止0.3m/s以下）、試験最大横G 0.87、ヨー応答10–90% 142ms、overshoot 13%。最大横Gは既存追従コントローラ・軌道逸脱判定に依存し絶対的なタイヤ限界ではない。平均Gは既存スクリプトが100km/h基準で算出しており、実開始速度と異なるので校正用に修正する。

Drift試験はgamepad/std、INERT=0.3、EXIT=1（phase2の3秒後に舵角入力0、throttle .35、5秒で終了）。最大連続β10–45°:
| 車両 | TC | 補助OFF | 補助ON |
|---|---|---:|---:|
| 86 | ON | 1.9s | 4.8s |
| 86 | OFF | 1.5s | 5.0s |
| S15 | ON | 0.0s | 4.4s |
| S15 | OFF | 0.0s | 4.5s |
補助が持続時間に大きく影響することは確認。OFFはdriftAssistのみで操舵補助はstdのまま。TC・ATの内部挙動も連動して変化するため、リア摩擦補正単独の効果ではない。phase2全体の指標であり終了時の振動回数・整定時間は未計測。生の出力を `test-results.txt` に保存。

## 新しい段階的分割計画（既存構造優先）
1. 基準スナップショット: 現行sourceのタグ付け、全車・代表試験の数値と状態履歴を記録。既存テストの実行環境固定。分割中は演算式・順番・時刻・初期値を変更しない。
2. `src/game/input.js` のDOM入力・バインディングと、純粋な `input/InputFilter.js`, `assist/SteeringAssist.js` を切り分ける。Controls.applyの互換ラッパーを維持し回帰試験。
3. `src/sim/car.js` は Car facade とstep順序を保持し、`physics/Contact.js`, `Suspension.js`, `RigidBody.js`, `Powertrain.js`, `Brakes.js`, `Aero.js` に段階抽出。既存tire.js/thermal.js/dmath.jsは再利用。`_drivetrain` の抽出はトルク伝達順と共有作業領域を検証してから。
4. 旧制御（drift補助/TCS/ABS/AT/EBC）を `control/legacy/` に隔離し、互換モードで回帰結果を維持。旧補助の物理書換えは互換試験専用とし、新設計に残さない。制御を物理から切り離す段階と制御則を変更する段階は別コミット。
5. 新物理API: `step(dt, actuatorCommand, surface)`、状態は読み取り専用snapshot、単位SI、座標規約を固定。物理にプレイヤー意図・走行モード・デバイスを渡さない。既存World/AIは同一の車両APIを利用。
6. 新制御: キーボードの入力整形、パッドのデッドゾーン、タッチ入力を独立。車体状態を参照して舵・駆動・制動に制約付き指令を出力。RECOVERとTRANSITIONは仮説分類であり、低信頼時は介入を弱める。中立入力だけで直進意図を断定しない。TCS/ABS/ESC/ATの競合を中央調停。リアグリップ・車体状態直接変更禁止。
7. 物理改修後にテスト: 純キャンバー、制動配分、ゲージ圧、ロール剛性、エネルギー収支、低速接地、衝突。1msを保持して別dtの感度を検証。
8. `src/game/main.js` からゲームループ、セッション、カメラ、リプレイ、設定反映を段階抽出。scene/audio/fxは既存資産を維持。スマホ実機測定後にWASM/Unityの選択を行う。

## 次の試験: 揺り返しの切り分け
平坦な広い舗装路、固定ギア・温度・初期状態、同一入力列を使用。標準操舵とdrift補助を直交比較、別試験でTCS/ABS/ATを一因子ずつ切替。操舵補助OFFは現行offではなく独立RAW経路を試験専用に設定する。β, r, beta dot, raw/filtered/actual steer, _rg, 直接ヨートルク, 各輪Fz/Fx/Fy, κ/α, TCS, ABS, EBC, gearを記録。回復開始後の符号反転（小角ノイズ除外）、最大逆振れ、整定時間、速度・進行方向、衝突の有無を比較。入力中立からの復帰はテストシナリオの一つであって、実際の操作意図は単純には推定できない。合格閾値はベースライン測定後に確定。

## 未実施
全33本の実行、ブラウザ・実機・実車との比較、完全な依存グラフ、物理演算・制御ゲインの最終決定、ファイル分割・修正。外部ライブラリ更新やWASM性能の判断は今回行っていない。
