# 自車の音源

「自動」と「Firing Order」は同じ WebAssembly 音源を使う。設定値は互換性のため mech のまま。
軽量版と従来版は別音源で、読み込みや処理の失敗時には代替音源に切り替える。

## 本家との差分を防ぐ仕組み

[Meenic/firing-order](https://github.com/Meenic/firing-order/tree/c189b53d1b9233995d2063c26bb8c08523a5f02b)
の firing-order.cpp 先頭から第7節末尾までの2521行を、そのまま
tools/firing-order/firing-order.hpp に収録した。ビルド時に改行を正規化してハッシュを検査する。
全34プリセット、エンジン、車両、マイク、空間処理、最終出力、自動運転を含む。
MIT ライセンスは同じディレクトリの LICENSE にあり、配布時に同梱する。

本家の calibrateLevels が計算する排気、吸気、機械音、空気抵抗の4項目は
ビルド時に同じWASM環境で計算して保存する。音声スレッドでの再計算を避けるため。
比較用の独立ビルドは起動時に本家の処理で再計算する。

## ゲームとの境界

ゲームの走行物理は従来どおり。bridge.cpp は本家の hold に回転数、アクセル、
点火カットを渡し、変速要求、ブレーキ、クラッチ、マイク位置を設定する。
ゲーム側の物理が回転数とトラクション制御を持つため、走行中は本家の内蔵TCを
setTraction(false) で無効にする。これを有効にしたまま hold にすると、低いギアで
内蔵TCが点火をランダムに落とし、未燃燃料が排気で爆ぜて全開加速中に火が出る。
排気炎は強さ0.2以下の弱いポップを除き、60 ms以上間隔を空けて点灯する。
始動中に発進した場合は、hold で始動タイマーが止まるため接続側で始動状態を終了する。
過給圧、車輪速、風、タイヤ音は本家の内部計算に従う。音源側の車速やギア比は
ゲームの車速・ギア比と一致しない場合がある。バックタービン音の追加合成は行わない。
ゲームでは切替フェード、端末レート変換、距離減衰、TVカメラ、コース反射、
他車とのミックス、最終出力保護が残る。

## 車種別の設定

本家の34種類は先頭に残し、ゲーム用の13種類を別に追加する。
tools/firing-order/profiles.mjs が ENGINES、buildSpec、MECH の諸元から
本家の EngineSpec を生成する。気筒ごとの点火角、排気バンク、一次管長、
排気量、圧縮比、バルブ開閉角、燃焼期間、吸気管とプレナムの寸法を反映する。
本家の設定を複製してから数値を指定するため、スターターや機械音、管の損失係数などは
複製元の値が残る。軽量版の音声処理を重ねることはない。

| 車種 | エンジン | 変速機 | 設定の複製元 |
|---|---|---|---|
| S15 | 2.0 L 直4ターボ、フラッター | 6速 | 2.0 TSI EA888 |
| 86 GT | 2.0 L 水平対向4気筒、自然吸気 | 6速 | Hot Hatch Four |
| 720S | 4.0 L フラットプレーンV8、過給あり | 7速 | Flat-plane V8 |
| KAZE GT | 直6、直4、直6ターボ、V6、V8の2種、V10、V12、水平対向6気筒、2ローター | 6速 | 各エンジン別 |

### 近似の範囲

- 本家はバンクごとに共通の直列配管を使う。分岐は代表経路を選び、直列区間は長さと容積を保ってまとめる。可変経路や特殊な消音室は再現しない。
- ターボは1系統。720Sの左右のターボは一括して扱い、再循環弁は本家のブローオフで近似する。ゲームのトルク増加率を過給圧の目安に使い、立ち上がり時間を本家の係数に換算する。
- ギア段数、変速時間、最上段の回転数と車速の関係、1速と最上段の比を反映する。中間ギアは本家が補間する。KAZE GTの車重は各モーターのフロント搭載・後輪駆動を基準とする。
- ロータリーは2ローターの各3面を計6室として扱い、ポート開閉角を本家の720度換算に合わせる。

エンジン、車種、配管の諸元や sounds の並びを変更した場合はWASMを再生成する。

## 再ビルドと比較

通常の配布ビルドは収録済みの firing-order.wasm をコピーする。
再生成には WASI SDK 25 と Node.js 24 を使用した。

```powershell
$env:WASI_SDK_PATH = 'C:/tools/wasi-sdk-25.0-x86_64-windows'
node tools/firing-order/build.mjs
node test/firing-order.mjs
bash build.sh
```

比較用に上記コミットの本家リポジトリを別に用意する。
Visual Studio の開発者用 PowerShell でリポジトリ直下から実行する。

```powershell
$upstream = 'C:/tools/firing-order'
$testDir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$source = 'tools/firing-order/reference.cpp'
cl /nologo /std:c++17 /O2 /EHsc /utf-8 "/I$upstream" $source "/Fo$testDir/ref.obj" "/Fe:$testDir/ref.exe"
& "$env:WASI_SDK_PATH/bin/clang++.exe" -std=c++17 -O3 -fno-exceptions -fno-rtti -mexec-model=reactor "-I$upstream" $source -o "$testDir/ref.wasm"
node tools/firing-order/parity.mjs "$testDir/ref.exe" "$testDir/ref.wasm"
```

全34種類で2秒、Rally Five-cylinder と Muscle V8 で12秒の自動運転を比較し、
独立ビルドの本家WASMとゲーム用WASMの全サンプルの一致を要求する。
Windows版は回転数を指定する3条件で最大絶対差が 1e-6 未満かを検査する。
Windows版の自動運転は波形が分岐するため差を表示する。上記はゲームの最終ミックス前の検査。
