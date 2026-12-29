# 湾岸ドライブ用の車体素材

[Quaternius – Cars](https://quaternius.com/packs/cars.html)
の NormalCar1.obj、NormalCar2.obj、SUV.obj を使用。
配布元の License.txt に基づき [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。

commuter-bodies.json はホイールを除いた車体を上記の順で収録。
p はミリメートル単位の XYZ 座標、faces は材質別の三角形インデックス。
drive-traffic.js で車体寸法と屋根形状を調整し、タイヤ、ミラー、
ナンバー、灯火類と塗装を追加。軽ハッチとミニバンは独自の派生形状。
ao は各頂点の周囲の面積と向き、距離から事前計算した明るさ（0〜255）。
