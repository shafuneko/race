// Reverse the existing OSM/GSI Haruna route, not its flat list of x,z scalars.
// touge.py labels each vertex with a nominal 2 m station. After smoothing,
// the visible road is ~39 m shorter: map markers and heights to real arc length.
export function harunaUphill(down) {
  const path = [], elevation = [];
  const distance = new Float64Array(down.path.length);
  // Begin at the last elevation key on the visible run-off. It becomes the
  // uphill run-up; the old runway becomes the finish run-off.
  const end = down.sprint.hidden[0][0];
  const origin = Math.floor(end / 4) * 4; // one elevation sample every 4 m
  let length = 0;
  for (let offset = 0; offset < down.path.length; offset += 2) {
    const i = (origin - offset + down.path.length) % down.path.length;
    const x = down.path[i], z = down.path[i + 1];
    if (offset) length += Math.hypot(x - path[offset - 2], z - path[offset - 1]);
    distance[i] = length;
    path.push(x, z);
  }
  length += Math.hypot(path[0] - path[path.length - 2], path[1] - path[path.length - 1]);
  for (const [s, y] of down.elevation) elevation.push([distance[s], y]);
  elevation.sort((a, b) => a[0] - b[0]);
  const startS = distance[down.sprint.finishS], finishS = distance[down.startS];
  const third = (finishS - startS) / 3;
  return {
    ...down, id: 'haruna_up', jp: '榛名山・上り', name: 'MT. HARUNA UPHILL',
    desc: '伊香保から峠の頂上へ。序盤の連続ヘアピンを抜け、標高差約450mを駆け上がる。',
    tag: '榛名山ヒルクライム。立ち上がりの加速を次のコーナーまでつなげよう。',
    path, elevation, startS, spawnS: startS - 25, quickS: startS - 140,
    sectors: [startS + third, startS + 2 * third],
    sprint: { finishS, hidden: [[distance[0], length]] },
  };
}
