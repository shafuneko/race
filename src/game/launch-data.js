export const COURSE_INFO = {
  kirishima: { desc: '標高差25mの山岳コース。下りで飛び込むT1、ブラインドの登りエス、560mのストレートが2本。', tag: '標高差25mの山岳サーキット。自分のゴーストと0.001秒を削るタイムアタックか、CPUとの周回レースか。' },
  wangan: { desc: '3車線の首都高速風ループ。壁は路肩のすぐ横、ランオフなし。1kmの直線2本とジャンクションのS字。', tag: '壁が迫る3車線の高速道路ループ。スリップストリームで並び、ジャンクションで仕掛ける。' },
  shiokaze: { desc: '平坦で高速な海沿いのコース。1.1kmのバックストレートの先のヘアピンが最大の抜きどころ。', tag: '平坦で高速な海沿いのサーキット。長いバックストレートからのヘアピンで、ブレーキングの勝負。' },
};

export const STORE = 'kirishima_v2';

export function modelFor(car, params) {
  return params.get('car') === 'none' ? null : (params.get('car') || car.model);
}
