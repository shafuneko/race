# REAL RACING R4 — Natural Countersteer（実走検証版）

## 目的・変更範囲
R3から変更した既存ソースは3ファイルのみ（既存ファイルの削除なし）。タイヤ、車体、空力、サスペンション、馬力、ギア比、LSD、ABS、車両諸元は未変更。
- `src/sim/control/traction.js`: スリップ誤差の初期値を `-Infinity` にし、有限な負誤差もPI更新に使用。接地駆動輪が無い場合はPIとカットを解除し、姿勢によるトルクカットも適用しない。アクセルを戻した場合やTCS非作動時にはスリップ角の微分履歴をクリア。既存SPORT目標値・PIゲイン・安定化閾値・ブレーキTCSは維持。トルク回復の滑らかさは実機で要評価。
- `src/assist/drift-steering.js`: 前軸局所速度方向を基準とし、操舵だけで横力を適度に残す有界補正を追加。最大3°、左右対称。`betaRate = (u*ax - v*az)/(u*u+v*v)-r`（平面近似、重力除去した加速度を使用）。パワー、後輪接地荷重・後輪横力/荷重、後輪駆動の有無、横滑り角、横滑り拡大速度、ブレーキに応じて補正を縮小。横滑りが大きい場合や拡大中、アクセルOFF、制動時は補正を弱める。プレイヤーの修正舵は従来通り独立加算し、角度/速度制限はR3から維持。目標ドリフト角や強制ヨー制御なし。
- `src/assist/steering.js`: デバッグ情報に `bias`, `betaRate` を追加。GRIP・SIMの操舵計算には変更なし。

本制御は、前輪横力と後輪駆動力の協調・横滑り角の時間変化という論文由来の考え方に基づく独自の簡易制御。論文の制御器をそのまま再現したものではない。係数は模擬試験で選定した暫定値。セルフアライニングトルクやステアリング軸慣性を実測データでモデル化したものでもない。
参考: R. Y. Hindiyeh, Dynamics and Control of Drifting in Automobiles, Stanford (2013), https://ddl.stanford.edu/publications/thesis/dynamics-and-control-drifting-automobiles ; A Controller Framework for Autonomous Drifting (2014), https://doi.org/10.1115/1.4027471 。

## TCSバグ再現
以前のcut=.6、kappa=.05、SPORT目標=.6で更新が省略されていた。R3はトルク倍率40%が残留、R4は最初の1msで100%に復帰。この単体結果はエンジントルク実測ではない。49条件の単体試験で負誤差、過大スリップ、全駆動輪非接地/再接地、アクセルOFF、中立/後退、TCS OFFを確認（RWD/FWD/AWD、通常/SPORT）。

## 比較試験
平坦無限路面、μ=1、dt=1ms、既存Car/Controls。R3の過去ログに加え、TCS修正のみ、操舵補正上限3°（R4）、4°候補を各216+288条件で実行。新規1512条件。左右同一方向のスリップ角10～45°連続時間を計測。全て模擬ドライバーで、コースに沿うライン追従ではない。

| TCS SPORT / 直進から進入し2秒維持 | R3 | TCS修正のみ | R4 3° | 4°候補 |
|---|---:|---:|---:|---:|
| S15 | 3/72 | 17/72 | 24/72 | 26/72 |
| 86 | 5/72 | 7/72 | 31/72 | 41/72 |

R4の3秒維持はS15 10/72、86 11/72、SPORT時スピン（80°超）は両車0/72。TCS OFF時にも失敗やスピンは存在する。進入は60/80/100km/h、2/3速固定、アクセル50/80/100%、lift/trail/feint/handbrake。左右のうち片側のみ。これらは人間の成功率ではない。

| TCS SPORT / 人工初期横滑り・模擬修正舵 | R3 | TCSのみ | R4 |
|---|---:|---:|---:|
| S15 3秒維持 | 10/18 | 18/18 | 18/18 |
| 86 3秒維持 | 12/18 | 18/18 | 18/18 |
| S15 平均絶対修正入力 | 65.9% | 42.0% | 26.6% |
| 86 平均絶対修正入力 | 66.4% | 46.8% | 28.8% |

人工初期横滑り試験は前進18m/s・横滑り±20°、2/3速固定とAT、アクセル50/80/100%、SPORT/OFF。R4のSPORT中立入力では2秒維持0/36、模擬修正操作では3秒維持36/36。模擬修正は試験用でゲームに導入しない。3秒後スティック・アクセルを離し、|beta|<3°かつ|yaw|<5°/秒が300ms以上続く条件で36/36整定。反対方向最大振れはS15 2.84°、86 3.25°（R3の同試験より大きい）。固定修正舵ではS15 12/18、86 18/18が試験の残り2秒以内に整定。4°候補は固定修正舵時の整定がS15 10/18、86 16/18で悪化し、中立でも2秒維持が18/36。操作技術を残す方針と回復性を考慮して3°採用。

## 検証結果
- 新TCS単体49ケース、R4操舵216ケース、従来R3操舵192ケース合格。
- R2の旧フラグ非干渉テスト36,000ステップ一致。
- GRIP/SIM、TCS OFF、4車種6駆動構成×3入力デバイス×2モード、216,000ステップの入力・物理状態がR3と厳密一致。TCS ONでは144,000ステップの有限値とcut範囲確認。TCS ONで旧挙動と完全一致することは意図しない。
- 旧回復試験48/48整定、スピン0（GRIP/DRIFT各24条件）。
- srcの57 JavaScriptファイル構文検査合格。既存ファイルの変更3件・削除0件。
- npm ci --offlineはThree.js 0.187.0のキャッシュ不足により失敗。最終ビルド・ブラウザ・スマホ・コントローラー実機・連続切り返し・実コースは未検証。全既存テストの完走も未確認。

## 再現方法
プロジェクトルートから:
```
node test/r4-traction.mjs
node test/r4-steering.mjs
node test/r3-steering.mjs
node test/r2-invariants.mjs
node test/r4-regression.mjs /path/to/R3/real-racing
node test/r2-recovery.mjs
node docs/r4-validation/study-corrected.mjs .
node docs/r4-validation/entry.mjs .
node docs/r4-validation/tcs-repro.mjs .
```
TCSのみ候補はR4のコピーの `src/assist/drift-steering.js` と `src/assist/steering.js` をR3から復元。4°候補はR4コピーの `biasMag` の `3 * RAD` を `4 * RAD` に変更。他のパラメータは同一。JSONLは各条件の測定結果、unit-tests.txt/regression.txtは合格ログ。

## Windows実走
R3とは別のフォルダへ展開し、package.jsonのあるreal-racingでGit Bash:
```
npm ci
bash build.sh
npx --yes http-server dist -p 8083
```
http://localhost:8083 。新しいポートで保存データを分離。S15・DRIFT・パッドを優先。TCS SPORTとOFF、ATと2/3速固定を比較。スティック中立で自動維持することは必須ではなく、アクセルと適切な加算修正舵で成立することが目標。GRIPの戻り、低速、高速、切り返し、終了の揺り返しも確認。R3はバックアップとして保持。
