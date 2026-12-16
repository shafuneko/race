// pipeline/courses/touge.py labels each x,z pair by its original 2 m
// sample index. Smoothing shortens corners, so those labels are no longer
// distances along the polyline consumed by Track. Convert once at build time.
export function tougeStations(raw) {
  const { path, sprint } = raw;
  const distance = new Float64Array(path.length / 2 + 1);
  for (let i = 2; i <= path.length; i += 2) {
    const j = i % path.length;
    distance[i / 2] = distance[i / 2 - 1] +
      Math.hypot(path[j] - path[i - 2], path[j + 1] - path[i - 1]);
  }
  const station = s => {
    const d = distance[s / 2];
    if (d == null) throw new RangeError('Expected a touge vertex station: ' + s);
    return d;
  };
  const keys = entries => entries.map(([s, v]) => [station(s), v]);
  const startS = station(raw.startS), finishS = station(sprint.finishS);
  const third = (finishS - startS) / 3;
  return {
    ...raw, timingRevision: 2,
    elevation: keys(raw.elevation), bank: keys(raw.bank), halfWidth: keys(raw.halfWidth),
    startS, spawnS: startS - 25, quickS: startS - 140,
    sectors: [startS + third, startS + 2 * third],
    sprint: { ...sprint, finishS, hidden: sprint.hidden.map(([a, b]) => [station(a), station(b)]) },
  };
}
