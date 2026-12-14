export const COURSE_INFO = {
  kirishima: { desc: '標高差25mの山岳コース。下りで飛び込むT1、ブラインドの登りエス、560mのストレートが2本。', tag: '標高差25mの山岳サーキット。自分のゴーストと0.001秒を削るタイムアタックか、CPUとの周回レースか。' },
  wangan: { desc: '3車線の首都高速風ループ。壁は路肩のすぐ横、ランオフなし。1kmの直線2本とジャンクションのS字。', tag: '壁が迫る3車線の高速道路ループ。スリップストリームで並び、ジャンクションで仕掛ける。' },
  shiokaze: { desc: '平坦で高速な海沿いのコース。1.1kmのバックストレートの先のヘアピンが最大の抜きどころ。', tag: '平坦で高速な海沿いのサーキット。長いバックストレートからのヘアピンで、ブレーキングの勝負。' },
};

export const STORE = 'kirishima_v2';

const MF_CONTEXT = Object.freeze({ physics: 'mf', store: STORE, lastSession: 'rr:last-session' });
const R5_CONTEXT = Object.freeze({ physics: 'r5', store: 'kirishima_v2:r5-test', lastSession: 'rr:last-session:r5-test' });

export function resolveLaunchContext(search) {
  return new URLSearchParams(search).get('physics') === 'r5-test' ? R5_CONTEXT : MF_CONTEXT;
}

export function isR5LaunchContext(context) {
  return context === R5_CONTEXT;
}

export function validateLaunchContext(context) {
  if (context !== undefined && context !== MF_CONTEXT && context !== R5_CONTEXT) {
    throw new Error('Invalid launch context');
  }
}

export function stageR5LaunchStorage(context, getStorage) {
  if (!isR5LaunchContext(context)) throw new Error('Invalid R5 launch context');
  let phase = 'staging';
  let pending;
  const check = key => {
    if (key !== context.store) throw new Error('Unexpected R5 storage key');
    if (phase === 'discarded') throw new Error('Inactive R5 storage transaction');
  };
  return {
    storage: Object.freeze({
      getItem(key) {
        check(key);
        if (phase === 'staging' && pending !== undefined) return pending;
        return getStorage().getItem(key);
      },
      setItem(key, value) {
        check(key);
        if (phase === 'staging') pending = value;
        else getStorage().setItem(key, value);
      }
    }),
    commit() {
      if (phase !== 'staging') throw new Error('Inactive R5 storage transaction');
      if (pending !== undefined) getStorage().setItem(context.store, pending);
      pending = undefined;
      phase = 'committed';
    },
    discard() {
      if (phase !== 'staging') return;
      pending = undefined;
      phase = 'discarded';
    }
  };
}


export function modelFor(car, params) {
  return params.get('car') === 'none' ? null : (params.get('car') || car.model);
}
