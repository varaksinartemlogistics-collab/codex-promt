import { mapSize } from "./maps.js";
// The same sampled centreline drives pricing, routing, rendering and movement.
export function alignment(game, { a, b, bend = 0, shape }) {
  const p = game.sites[a],
    q = game.sites[b];
  if (!Number.isFinite(bend) || Math.abs(bend) > 0.32)
    throw Error("Недопустимый изгиб");
  // A link cut by a siding keeps the course it had before.
  if (shape) return [p, ...shape, q];
  if (!bend) return [p, q];
  const { scale } = mapSize(game.size);
  const dx = q.x - p.x,
    dz = q.z - p.z;
  const count = Math.ceil(Math.hypot(dx, dz) / 1.25);
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count,
      f = 4 * bend * t * (1 - t);
    const x = p.x + t * dx - f * dz,
      z = p.z + t * dz + f * dx;
    if (Math.abs(x) > 62 * scale || Math.abs(z) > 42 * scale)
      throw Error("За пределами долины");
    return { x, z };
  });
}
export function length(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++)
    d += Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].z - points[i - 1].z,
    );
  return d;
}

export const secondTrackGauge = 1.9;

// Offset to the left of A → B, using neighbouring points for the tangent.
export function secondTrackPath(game, link) {
  const points = alignment(game, link);
  return points.map((point, index) => {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - previous.x;
    const dz = next.z - previous.z;
    const size = Math.hypot(dx, dz) || 1;
    return {
      x: point.x + (secondTrackGauge * dz) / size,
      z: point.z - (secondTrackGauge * dx) / size,
    };
  });
}

export function segment(game, a, b, mode) {
  const link = game.links.find(
    (l) =>
      l.mode === mode && ((l.a === a && l.b === b) || (l.a === b && l.b === a)),
  );
  if (!link) throw Error("Нет соединения");
  const points = alignment(game, link);
  return a === link.a ? points : points.reverse();
}
export function routeLength(game, path, mode) {
  return path
    .slice(1)
    .reduce((sum, to, i) => sum + length(segment(game, path[i], to, mode)), 0);
}
export function itinerary(game, path, mode) {
  const points = [game.sites[path[0]]];
  for (let i = 1; i < path.length; i++)
    points.push(...segment(game, path[i - 1], path[i], mode).slice(1));
  return points;
}
