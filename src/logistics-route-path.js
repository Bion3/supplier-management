export const routeOverviewView = [65, 37, 990, 520];
export const projectRoutePoint = ([lon,lat]) => [(lon+13)/149*1100,(65-lat)/55*610];

// Connect the original stations and waypoints directly, as on the public map.
export function routeEdgePath(edge, nodes) {
  const at = id => [nodes[id].lon,nodes[id].lat];
  return [at(edge.nodes[0]), ...edge.via, at(edge.nodes[1])]
    .map((point,index) => (index ? 'L' : 'M') + projectRoutePoint(point).map(value => value.toFixed(2)).join(','))
    .join(' ');
}
