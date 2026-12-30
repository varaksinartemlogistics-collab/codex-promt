// The second track of a passing siding: how it is drawn and which trains use
// it. The simulation knows only that the siding holds one train per direction.
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
} from "three";
import { segment, length } from "./alignment.js";
import { isSiding } from "./junctions.js";

const gauge = 1.1,
  reach = 6.5,
  taper = 2;
const spread = (u) =>
  gauge * Math.max(0, Math.min(1, (reach - Math.abs(u)) / taper));

// The two neighbours of a siding in the order their links were built. The loop
// lies to the right of the direction from the first to the second.
function ends(game, node) {
  return game.links
    .filter(({ a, b }) => a === node || b === node)
    .map(({ a, b }) => (a === node ? b : a));
}

// Two sidings close together with loops on the same side share one long loop.
// Returns how far towards each neighbour that joined part goes, or zero.
function joins(game, node) {
  return ends(game, node).map((next, side) => {
    if (!isSiding(game.sites[next])) return 0;
    const [first, second] = ends(game, next);
    if ((side ? first : second) !== node) return 0;
    const size = length(segment(game, node, next, "rail"));
    return size < 2 * reach ? size / 2 : 0;
  });
}

// Offset of the loop `u` units from the node, towards the second neighbour.
function offset(u, [before, after]) {
  return Math.abs(u) <= (u < 0 ? before : after) ? gauge : spread(u);
}

// Sideways shift of a point `s` units along the route. Trains heading for the
// second neighbour take the loop, on their right; the others stay straight.
export function loopShift(game, line, s, point) {
  const { path } = line;
  const sign = line.returning ? -1 : 1;
  let along = 0,
    shift = 0;
  for (let i = 1; i < path.length - 1; i++) {
    along += length(segment(game, path[i - 1], path[i], "rail"));
    const node = path[i];
    if (!isSiding(game.sites[node]) || Math.abs(s - along) >= reach) continue;
    const second = ends(game, node)[1];
    if (path[i + sign] !== second) continue;
    const u = path[i + 1] === second ? s - along : along - s;
    shift = Math.max(shift, offset(u, joins(game, node)));
  }
  if (!shift) return point;
  return {
    x: point.x - sign * shift * point.dz,
    z: point.z + sign * shift * point.dx,
  };
}

// Loop centreline from one side of the node to the other.
function loop(game, node, [first, second]) {
  const before = segment(game, node, first, "rail").reverse(),
    after = segment(game, node, second, "rail");
  const route = [...before, ...after.slice(1)];
  const middle = length(before);
  const joined = joins(game, node);
  const from = -(joined[0] || reach),
    to = joined[1] || reach;
  const count = Math.ceil((to - from) / 0.5);
  const points = [];
  let i = 1,
    passed = 0;
  for (let step = 0; step <= count; step++) {
    const u = from + ((to - from) * step) / count;
    const at = middle + u;
    let size;
    for (;;) {
      size = Math.hypot(
        route[i].x - route[i - 1].x,
        route[i].z - route[i - 1].z,
      );
      if (at <= passed + size || i === route.length - 1) break;
      passed += size;
      i++;
    }
    const dx = (route[i].x - route[i - 1].x) / size,
      dz = (route[i].z - route[i - 1].z) / size;
    const side = offset(u, joined);
    points.push({
      x: route[i - 1].x + (at - passed) * dx - side * dz,
      z: route[i - 1].z + (at - passed) * dz + side * dx,
    });
  }
  return points;
}

export function sidingTracks(game) {
  const parts = [];
  game.sites.forEach((site, node) => {
    if (!isSiding(site)) return;
    const neighbours = ends(game, node);
    if (neighbours.length !== 2) return;
    const points = loop(game, node, neighbours);
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i];
      const size = Math.hypot(q.x - p.x, q.z - p.z);
      const frame = new Matrix4()
        .makeRotationY(-Math.atan2(q.z - p.z, q.x - p.x))
        .setPosition(p.x, 0, p.z);
      const beam = (x, y, z, w, h, d, color) =>
        parts.push({
          matrix: new Matrix4()
            .makeScale(w, h, d)
            .setPosition(x, y, z)
            .premultiply(frame),
          color,
        });
      beam(size / 2, 0.047, 0, size + 0.08, 0.09, 0.98, 0x767269);
      beam(size / 2, 0.113, 0, 0.15, 0.06, 0.96, 0x513f36);
      for (const z of [-0.32, 0.32])
        beam(size / 2, 0.163, z, size + 0.06, 0.065, 0.072, 0xd7d6ce);
    }
  });
  const mesh = new InstancedMesh(
    new BoxGeometry(),
    new MeshLambertMaterial(),
    parts.length,
  );
  const color = new Color();
  parts.forEach((part, i) => {
    mesh.setMatrixAt(i, part.matrix);
    mesh.setColorAt(i, color.setHex(part.color));
  });
  mesh.receiveShadow = true;
  return mesh;
}
