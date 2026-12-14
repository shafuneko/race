#!/usr/bin/env python3
"""Render the private Japanese report and a public aggregate-only appendix."""
from pathlib import Path
import json,math,sys
w=Path(sys.argv[1]);e=w/'evidence'
a=json.loads((e/'final-audit.json').read_text())
o=json.loads((e/'material-oracle.log').read_text())
r=json.loads((e/'restart-and-inflow.log').read_text())
m=a['bibliography']; t=a['totals']['whole']; c=a['comparisons']['whole']; tr=a['trend']['whole']
required={'time','anchor','timeFine','space','spaceFine','cap','t3p90625','t1p953125',
          's512t7p8125','cap2p5t7p8125','replayAnchor'}
assert required<=set(m) and a['regression']['exact'] and o['status']==r['status']=='PASS'
models=e/'ADAPTIVE_DECISIONS.md'
assert models.is_file(),models
label={'whole':'全0–0.8 s','coast':'0–0.4 s','brake':'0.4–0.8 s','brakeFirst50ms':'0.4–0.45 s','lateBrake':'0.6–0.8 s'}
primary=['time','anchor','timeFine','t3p90625','t1p953125']
def f(x,n=9):return '—' if x is None else f'{x:.{n}f}'
def ff(x):return f(x,6)
def sc(x):return f'{x:.5g}'
def secs(x):return '—' if x is None else f'{x:.9f}'
code=(e/'COMPUTE_GIT.txt').read_text().split()
base='df87cfce24ee7dbebad1790832a922cbf597d06f'
assert code[2]==base
io='99f3ce7db3d1fc5625aa38113bb6f0a43feb10c7888dea2e3f9ec205b48e26ef'
lines=[f'''# F25 rear+x の符号付きヨー力積：時間収束と数値不確かさ

対象は F25 の **rear+x（輪 2）の全801受理区間、0.8 s**。元の区間 t/dt、一般化速度、支持枠、公称点、面圧、初期面積と流入面積流束、異方弾性、摩擦と反力偶力を保持した。I は路面が車輪に与える fwd×lat 正のヨー力積 [N m s]、J は法線を除く world xyz 力積 [N s]、P は塑性仕事 [J]。区間出力は積分済み。候補値や候補の順位は参照せず、実車・車体連成と採否は対象外。

元 ZIP は 2,164,433 B、SHA-256 `{io}`、F25 は `{a['input']}`。指定の6旧結果をハッシュ照合して使い、容量の旧対照だけは添付 SOURCES.json の integration replay と区別。開始 Draft #20 は `{base}` / tree `d43020ed322f0627cb70b65dddb8867e0aa25c97`。今回の実行 `{code[0]}` / tree `{code[1]}`。事前登録 `0c9e6afba67a6997bd1abcd3e9b0a212940f94aa71af045ccbebb454cfe2f759`。掲載提案と遠隔の最終HEADは実行ハッシュと区別する。

## 全時間系列の一軸時間比較

256×96、0.01 N を維持。差は **細かい側−粗い側**。p は隣接絶対差の比から得た観測次数で、符号一致を別記した。粗い設定を除外していない。正負別は受理区間の I の符号であり、区間内での瞬間的な反転は判定しない。

|上限 [µs]|I [N m s]|I正|I負|直前との ΔI|区間差絶対和|観測 p|
|---:|---:|---:|---:|---:|---:|---:|''']
for i,k in enumerate(primary):
 v=t[k];z=None if not i else c[primary[i-1]+'->'+k]
 lines.append(f"|{m[k]['settings'][2]:g}|{f(v['I'])}|{f(v['Ipositive'])}|{f(v['Inegative'])}|{f(z['deltaI'] if z else None)}|{f(z['L1DeltaI'] if z else None)}|{f(tr['order'][i-2] if i>1 else None,4)}|")
fine=t[primary[-1]];nxt=c['t3p90625->t1p953125']
lines.append(f'''
最細主系列の正・負は +{ff(fine['Ipositive'])} / {ff(fine['Inegative'])} N m s、絶対量 {ff(fine['Iabs'])} から正味 {ff(fine['I'])} が残った。相殺した正味を分母にすると、区間差絶対和を絶対力積で割った値とは大きく異なる。最後の時間差は正味の {100*abs(nxt['deltaI'])/abs(fine['I']):.5f}%、区間差絶対和は絶対力積の {100*nxt['L1DeltaI']/fine['Iabs']:.5f}%。前進・制動開始・終盤を以下で別に示す。

## 指定時刻と 50 ms 区間
左から最細の正負・正味、15.625→7.8125 と 3.90625→1.953125 µs の符号付き差・絶対和、最後の比較の最大受理区間平均モーメント差の絶対値と開始時刻。単位は I [N m s]、平均差 [N m]、時刻 [s]。時間差の他の段や空間・容量対照も数値 JSON に保存。

|時間|I正 / I負 / 正味|ΔI / Σ絶対 15.625→7.8125|ΔI / Σ絶対 3.90625→1.953125|最大平均差 @ t|
|---|---|---|---|---|''')
for k,lo,hi in a['windows']:
 v=a['totals'][k][primary[-1]];w=a['comparisons'][k];b=w['anchor->timeFine'];d=w['t3p90625->t1p953125'];p=d['maxMeanMomentDelta']
 title=label.get(k,f'{lo:.2f}–{hi:.2f} s')
 lines.append(f"|{title}|{ff(v['Ipositive'])} / {ff(v['Inegative'])} / {ff(v['I'])}|{f(b['deltaI'])} / {f(b['L1DeltaI'])}|{f(d['deltaI'])} / {f(d['L1DeltaI'])}|{ff(p['v'])} @ {secs(p['t'])}|")
ncut=sum(bool(x) for x in a['straddles'].values())
lines.append(f'''
真に集計端を跨ぐ受理区間を含んだ集計枠は {ncut}。跨ぐ場合の比例分配は区間平均に基づく集計近似であり、個別の fraction と絶対量を JSON に記録した。原本 t/dt は変更していない。局所の窓から全0.8秒の誤差を推定しない。

## 空間・容量と時間の混合差

|対照（細・厳しい側−基準）|ΔI [N m s]|区間差絶対和 [N m s]|最大平均モーメント差 [N m] @ 時刻|
|---|---:|---:|---|''')
controls=['space->anchor','anchor->spaceFine','timeFine->s512t7p8125','t3p90625->s512t3p90625',
          's512t7p8125->s1024t7p8125','anchor->cap','timeFine->cap2p5t7p8125','t3p90625->cap2p5t3p90625']
for k in controls:
 if k not in c:continue
 q=c[k];p=q['maxMeanMomentDelta']
 lines.append(f"|{k}|{f(q['deltaI'])}|{f(q['L1DeltaI'])}|{ff(p['v'])} @ {secs(p['t'])}|")
for k,g in a['interactions']['whole'].items():
 if g:lines.append(f"\n- {k}: 2つの同一軸差の差は {f(g['deltaI'])} N m s。")
lines.append('\n'+models.read_text())
lines.append('''
## 条件付き数値不確かさと保証できない範囲
''')
x=a['conditional'];obs=a['observedTime'];allobs=a['observedAll'];g=a['analyticGrossModelBound']
lines.append(f"主時間系列の観測範囲は [{f(obs[0])}, {f(obs[1])}]、今回と添付の全設定の観測範囲は [{f(allobs[0])}, {f(allobs[1])}] N m s。観測された点の範囲であり、真値の包囲ではない。細時刻の基準は {f(fine['I'])} N m s。")
if x['interval']:
 b=x['B'];l,u=x['interval']
 lines.append(f"\n条件付き感度区間 **[{f(l)}, {f(u)}] N m s**。終盤の時間細分差の符号と観測次数が事前条件を満たし、未観測の時間差が各細分で0.65倍以下という仮定では、残りの時間変位は 0.65/(1−0.65)×最後の差 = {f(b['time'])} N m s。空間 {f(b['space'])}、容量 {f(b['capacity'])}、観測した時間×空間 {f(b['resolvedSpaceTime'])}、時間×容量 {f(b['resolvedCapTime'])}（いずれも各軸で観測した最大絶対差の2倍）、出力行の和の丸め {sc(b['outputSumRounding'])} N m s を加算し、中心の両側に取った。2倍は経験的な余裕で、定理ではない。一次外挿 {f(x['oneTermLinearExtrapolation'])} は参考のみ。")
else:
 lines.append(f"\n最後の時間系列が事前の符号・観測次数条件を満たさないため、尾部を幾何級数で扱った有限の推定区間を採用しない。粗い結果を削除して通し直さない。")
lines.append(f"""
空間×容量、より高次の相互作用、材料点更新内部の丸め、未知の尾部は有界と証明していない。出力和の丸めは IEEE-754 の通常加算と補償和の比および γₙΣ|I| で検査したが、何十億回の材料更新の丸めはこの値に含まれない。相殺・非単調な空間差・降伏開始/離脱の変更で条件は破れる。したがって解に対する**厳密な数値誤差区間は未確定**。未観測項の上限を別途証明するなら、上の数値区間の両側にその分を足す必要がある。

別の意味で、連続の摩擦制約 |f|≤μ N S と設定された長方形面圧を仮定する粗い数学的物理限界は [{ff(g['interval'][0])}, {ff(g['interval'][1])}] N m s。E_S(r²)=(A²+B²)/5、∫S²=36/25 と |e×f|≤|1/Kx−1/Ky|C²/2 を使い、μ√E_S(r²)∫Ndt+|1/Kx−1/Ky|μ²(36/25)∫N²dt/2 で評価した。これは符号の証明でも、実用的な誤差幅でもない。
""")
closed=o['closedAnisotropicCap']; states=o['elasticYieldUnload']['oracle']['events']
lines.append(f'''## 独立の材料点と誤差源

材料軸で R(x,y)=(-y,x)、a=Qᵀ(s−O Rr)−O Re、f=K e。C=μNS>0 の降伏面上で n=f/||f|| とし n·f'=C' を課すと `λ=(n·Ka−C')/(n·Kn)`。λ>0 で f'=K(a−λn)、λ≤0 なら除荷し弾性へ戻る。独立解は C と角度で拘束を満たし、各枝を RK4、切替を二分探索した。仕事は支持枠の力から別に積分。量産射影には依存しない。

圧力も出口も変化しない異方性の連続降伏試験は角度 ODE を分離し、閉じた積分で J,I,P,W,E を照合した。鏡映で符号も検査。旧有限増分の終端応力ベクトル誤差 [N] は 31.25→15.625→7.8125→3.90625→1.953125 µs で {', '.join(ff(z['stress_N']) for z in closed['finiteStepDiff'])}。この例では容量を守っていても塑性流れ方向が遅れ、ほぼ一次の有限刻み差が残る。独立な弾性→降伏→除荷は {', '.join(f"{1000*z['t']:.6f} ms ({z['to']})" for z in states)} で切り替わり、半刻みで一致を確認した。実入力の物質点は元の前縁流入から応力を持ち越し、両方法で同じ初期応力と軌道を使った。

|F25 局所 start [s]|降伏／弾性時間 [ms]|有限増分 I−独立 I : 31.25→1.953125 µs [N m s]|扱い|
|---|---|---|---|''')
for d in o['actualRays']:
 sec=d['oracle']['seconds']; p=d['compare']
 lines.append(f"|{secs(d['time'])}|{1000*sec['active']:.5f} / {1000*sec['elastic']:.5f}|{sc(p[0]['signedI_Nms'])} → {sc(p[-1]['signedI_Nms'])}|局所材点のみ|")
lines.append(f'''
中心的な観測は、一定容量でも持続降伏で方向遅れが残り、F25 .710 s の実荷重局所でも近い縮み方を示す一方、.789 s の弾性例では差がほぼ1/4ずつ減る、というもの。これだけで全履歴の差を単一原因に割り当てない。開始容量固定の局所反証も収録し、F25 本計算の圧力を置換していない。圧力戻りと退出は荷重線形・容量曲線で別検査し、純縦の容量低下に伴う途中退出は独立の解析積分と照合。同じ .710 s でも流入区間が異なる材点で I 差の符号が反対になり、ある材点は細分で符号が変わった。局所の符号を全輪の符号や全差の因果分解として使わない。流入時刻は同一格子の時間細分では保持し、弾性の流入時刻求積の別試験では中点の誤差が時刻節点数の逆二乗に一致した。容量再分割は幅と件数から点検し、圧力許容軸と混ぜない。接触縁 C=0 や任意の隠れた多回切替を独立角度解が保証するわけではない。

## 実効幅、収支、再現
''')
lines+=['|設定|親／葉の数|葉 min/max [µs]|葉実効 h [µs]|流入/退出切断|容量分割|','|---|---:|---:|---:|---:|---:|']
for k,v in a['audits'].items():
 if not v['step']: continue
 d=v['step'];p=d['parent'];l=d['leaf']
 lines.append(f"|{k}|{p['count']} / {l['count']}|{sc(l['minH']*1e6)} / {sc(l['maxH']*1e6)}|{sc(l['effectiveH']*1e6)}|{d['entryCuts']} / {d['exitCuts']}|{d['splits']}|")
aw=a['audits']; wmax=max(x['maxima']['work']['v'] for x in aw.values())
jn=max(x['maxima']['normal']['v'] for x in aw.values());leg=max(x['maxima']['ledger']['v'] for x in aw.values())
cont=sum(x['continuousOver'] for x in aw.values());dis=sum(x['discreteOver'] for x in aw.values())
alln=sum(q['rows'] for q in m.values())
lines.append(f'''
葉実効幅は Σ(w h²)/Σ(w h)。旧ファイルのない葉計測を後から補わない。全{alln:,}設定×受理区間の接平面と仕事恒等式 `W=sx(fwd·J)+sy(lat·J)−OI` を別実装で検算した。最大法線成分 {sc(jn)} N s、仕事恒等式残差 {sc(wmax)} J。W−P−ΔE の最大絶対値 {sc(leg)} J は独立の数値収支で、熱や摩擦予算へ足していない。連続 μNdt / 離散 μ∫NSdt 超過は {cont} / {dis} 区間。離散予算の容量許容・圧力積分分と局所容量の両側境界および丸めは別の検査。回帰で既存の標準 P/I/J/W/E を含む 801行と統計・容量証明が新実行と完全一致。従来の Node.js 入口は 2ファイルでバイト一致。流入グループでの中断・V8チェックポイントからの再開は小試験で数値とテレメトリが一致した。

Node.js v24.24.0。正しい元 ZIP を展開して `sha256sum -c SHA256SUMS` と `node check-input.mjs` を実行する。次はクリーンな**実行コミット**から行う。再現時はその環境の実行ハッシュと設定を記録する。生データ、区間 t/dt/I/P/J/W/E、粒子数、時刻、親刻み、実効幅、終了コード、ファイルSHAは ZIP に付属する。

```sh
test "$(git rev-parse HEAD)" = {code[0]}
src=test/research/a8-independent
in=/path/to/Astra-ZIP-expanded/inputs
out="$(mktemp -d)"
node "$src/pij-analytic.mjs"
node "$src/f25-time.mjs" "$in" "$out" t3p90625
node "$src/f25-time.mjs" "$in" "$out" t1p953125
node "$src/f25-time.mjs" "$in" "$out" s512t7p8125
node "$src/f25-time.mjs" "$in" "$out" cap2p5t7p8125
node "$src/f25-time.mjs" "$in" "$out" replayAnchor
```

`reproduction/run-f25-phase4.sh` は設定単位に成功ハッシュのレシートを作る。監査は同レシートを必要とするため、ZIP記載のディレクトリ配置またはレシート付き起動方法を使う。独立資料 `f25-material-test.mjs`、`f25-replay-test.mjs`、`f25-time-audit.mjs` は解析・掲載版側で実行。入力本体の再配布と他輪のゼロ埋めは行っていない。02への比較は統合担当の指示に従い、この有限感度スケールを真の誤差上限や採否決定に使用しない。
''')
report='\n'.join(lines)
(e/'F25-rear-plus-time-report-ja.md').write_text(report)
pub=f'''## F25 rear+x のヨー力積：全履歴の追加時間対照

輪2、全801受理区間だけのオフライン参照。初期・流入の面積重み、固定した入力と支持点、摩擦則は変更しない。\\(I\\) の正は fwd×lat。新入口 `f25-time.mjs` は親・実効葉幅、流入・退出、容量分割、収支を保存し、既存入口と形式は保持した。実行ハッシュは `{code[0]}` / tree `{code[1]}`。候補・車体連成・採否は対象外。

256×96、0.01 N に固定した I [N m s]：
{ ' → '.join(f"{m[k]['settings'][2]:g} µs: {f(t[k]['I'])}" for k in primary) }。
最後の時間差は {f(nxt['deltaI'])}、区間差絶対和は {f(nxt['L1DeltaI'])} N m s。最細は正 {ff(fine['Ipositive'])} / 負 {ff(fine['Inegative'])} N m s の相殺を含む。
7.8125 µs の空間 256×96→512×192 は {f(c['timeFine->s512t7p8125']['deltaI'])}、容量 .01→.0025 N は {f(c['timeFine->cap2p5t7p8125']['deltaI'])} N m s。観測範囲は真値を包囲しない。未観測の高次相互作用や材料演算の丸めがあるため、厳密な数値誤差区間は未確定。

独立材料点で `λ=(n·Ka−C')/(n·Kn)` を直接積分した。同一容量でも混合方向の塑性流れの遅れが残り、固定容量の終端応力差 {ff(closed['finiteStepDiff'][0]['stress_N'])}→{ff(closed['finiteStepDiff'][-1]['stress_N'])} N（31.25→1.953125 µs）。F25 の局所降伏と弾性の対照を別に検査し、この局所結果を全履歴の上下限に使わない。旧標準801区間の全数値は完全一致。全{alln:,}区間を独立検算し、連続／離散摩擦予算超過は {cont} / {dis}。残差は熱に計上しない。

```sh
src=test/research/a8-independent
node "$src/f25-replay-test.mjs"
node "$src/f25-material-test.mjs" /path/to/original/inputs
node "$src/f25-time.mjs" /path/to/original/inputs "$(mktemp -d)" t3p90625
```

数字の詳細、50 ms区間、未採録設定の明細、入力と出力のハッシュ・実行ログは私的な検証資料に収録した。
'''
pub=pub.replace('\\(I\\)','I')
(e/'F25-rear-plus-public-appendix.md').write_text(pub)
print(e/'F25-rear-plus-time-report-ja.md')
