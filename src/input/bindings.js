
// ---- bindings ----
// keyboard: action -> [codes];  pad: action -> {t:'b', i} button | {t:'a', i, rest, full} axis (pedal / half axis)
// steer on a pad: {t:'a', i, inv} full axis
export const ACTIONS = [
  ['steerL', 'ステア左'], ['steerR', 'ステア右'], ['throttle', 'アクセル'], ['brake', 'ブレーキ'], ['handbrake', 'サイドブレーキ'], ['clutch', 'クラッチ'],
  ['shiftUp', 'シフトアップ'], ['shiftDown', 'シフトダウン'], ['camera', 'カメラ'], ['look', '後方確認'], ['quick', 'クイックリトライ'], ['reset', 'コースに戻る'], ['pause', 'ポーズ'],
];
export function defaultBindings() {
  return {
    key: {
      steerL: ['ArrowLeft', 'KeyA'], steerR: ['ArrowRight', 'KeyD'], throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'],
      handbrake: ['Space'], clutch: ['KeyZ'], shiftUp: ['KeyE', 'ShiftLeft'], shiftDown: ['KeyQ', 'ControlLeft'],
      camera: ['KeyC'], look: ['KeyV'], quick: ['Enter', 'KeyT'], reset: ['KeyR'], pause: ['Escape', 'KeyP'], mute: ['KeyM'], restart: ['Backspace'],
    },
    // standard-mapping gamepad (Xbox / PlayStation layout)
    padVersion: 2,
    pad: {
      steer: { t: 'a', i: 0, inv: false },
      throttle: { t: 'b', i: 7 }, brake: { t: 'b', i: 6 }, handbrake: { t: 'b', i: 1 }, clutch: null,
      shiftUp: [{ t: 'b', i: 5 }], shiftDown: [{ t: 'b', i: 4 }],
      camera: [{ t: 'b', i: 3 }], look: null, quick: [{ t: 'b', i: 13 }], reset: [{ t: 'b', i: 8 }], pause: [{ t: 'b', i: 9 }], restart: [{ t: 'b', i: 12 }],
    },
  };
}
// Historical default and an old deliberate singleton R3 binding were stored identically.
export function migratePadBindings(bindings) {
  if (!(bindings.padVersion >= 2)) {
    const pad = bindings.pad;
    const exactButton = (b, i) => b?.t === 'b' && b.i === i && Object.keys(b).length === 2;
    const exactButtons = (list, ...indices) => Array.isArray(list) &&
      list.length === indices.length && indices.every((i, k) => exactButton(list[k], i));
    if (pad) {
      if (exactButtons(pad.look, 11)) pad.look = null;
      const oldShiftUp = exactButtons(pad.shiftUp, 0, 5);
      const oldShiftDown = exactButtons(pad.shiftDown, 2, 4);
      if (oldShiftUp) pad.shiftUp = null;
      if (oldShiftDown) pad.shiftDown = null;
      // Keep custom assignments, even if that leaves an old default shift unassigned.
      const occupied = i => Object.values(pad).some(list =>
        [].concat(list || []).some(b => b?.t === 'b' && b.i === i));
      if (oldShiftUp && !occupied(5)) pad.shiftUp = [{ t: 'b', i: 5 }];
      if (oldShiftDown && !occupied(4)) pad.shiftDown = [{ t: 'b', i: 4 }];
    }
    bindings.padVersion = 2;
  }
  return bindings;
}
const KEYNAMES = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ShiftLeft: 'Shift', ShiftRight: '右Shift', ControlLeft: 'Ctrl', ControlRight: '右Ctrl', AltLeft: 'Alt', Space: 'Space', Escape: 'Esc', Enter: 'Enter', Backspace: 'BS', Tab: 'Tab' };
export const keyLabel = (c) => !c ? '—' : KEYNAMES[c] || c.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'テンキー');
export const padLabel = (b) => {
  if (!b) return '—';
  if (Array.isArray(b)) return b.map(padLabel).join(' / ');
  const names = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→'];
  return b.t === 'b' ? (names[b.i] || 'B' + b.i) : `軸${b.i}${b.inv ? '(反転)' : ''}`;
};
