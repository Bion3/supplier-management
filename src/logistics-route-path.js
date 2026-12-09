export const routeOverviewView = [65, 37, 990, 520];
export const projectRoutePoint = ([lon,lat]) => [(lon+13)/149*1100,(65-lat)/55*610];

export function routeEdgePath(edge, nodes) {
  const at = id => projectRoutePoint([nodes[id].lon,nodes[id].lat]);
  return curvedRoutePath([at(edge.nodes[0]),...edge.via.map(projectRoutePoint),at(edge.nodes[1])]);
}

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
    if (length < 48) return move + 'L' + format(end);
    const direction = dx < 0 || (dx === 0 && dy < 0) ? -1 : 1;
    const bend = direction * Math.min((length - 48) * 0.08, 9) / length;
    return move + 'Q' + format([(start[0] + end[0]) / 2 - dy * bend, (start[1] + end[1]) / 2 + dx * bend]) + ' ' + format(end);
  }

  function control(point, before, after, other, limit) {
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dx, dy);
    const scale = length ? Math.min(1 / 6, Math.abs(limit) / length) * Math.sign(limit) : 0;
    return format([dx,dy].map((delta,i) => {
      const min = Math.min(point[i],other[i]);
      const max = Math.max(point[i],other[i]);
      return Math.max(min,Math.min(max,point[i] + delta * scale));
    }));
  }

  return points.slice(1).reduce((path, to, index) => {
    const from = points[index];
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]) / 4;
    const outgoing = control(from, points[index - 1] ?? from, to, to, span);
    const incoming = control(to, from, points[index + 2] ?? to, from, -span);
    return path + 'C' + outgoing + ' ' + incoming + ' ' + format(to);
  }, move);
}
