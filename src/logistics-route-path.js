// Geographic schematic: preserve every station and waypoint while softening the joins.
export function curvedRoutePath(points, precision = 1) {
  const format = point => point.map(value => Number(value.toFixed(precision))).join(',');
  const [start, end] = points;
  if (!start) return '';
  const move = 'M' + format(start);
  if (!end) return move;

  if (points.length === 2) {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const length = Math.hypot(dx, dy);
    if (!length) return move;
    const bend = Math.min(length * 0.16, 20) / length;
    return move + 'Q' + format([(start[0] + end[0]) / 2 - dy * bend, (start[1] + end[1]) / 2 + dx * bend]) + ' ' + format(end);
  }

  function control(point, before, after, limit) {
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dx, dy);
    const scale = length ? Math.min(1 / 6, Math.abs(limit) / length) * Math.sign(limit) : 0;
    return format([point[0] + dx * scale, point[1] + dy * scale]);
  }

  return points.slice(1).reduce((path, to, index) => {
    const from = points[index];
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]) / 4;
    const outgoing = control(from, points[index - 1] ?? from, to, span);
    const incoming = control(to, from, points[index + 2] ?? to, -span);
    return path + 'C' + outgoing + ' ' + incoming + ' ' + format(to);
  }, move);
}
