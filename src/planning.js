import { alignment, length } from "./alignment.js";

export function clearance(point, points) {
  let nearest = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      dx = b.x - a.x,
      dz = b.z - a.z;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz),
      ),
    );
    nearest = Math.min(
      nearest,
      Math.hypot(point.x - a.x - t * dx, point.z - a.z - t * dz),
    );
  }
  return nearest;
}

function overlaps(path, other, sharedPair) {
  // Stations share a forecourt. Reject extended overlaps but allow crossings.
  let occupied = 0;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1],
      q = path[i],
      dx = q.x - p.x,
      dz = q.z - p.z;
    const size = Math.hypot(dx, dz),
      count = Math.ceil(size / 0.55);
    for (let n = 0; n < count; n++) {
      const t = (n + 0.5) / count,
        x = p.x + dx * t,
        z = p.z + dz * t;
      if (
        [path[0], path.at(-1), other[0], other.at(-1)].some(
          (s) => Math.hypot(s.x - x, s.z - z) < 6,
        )
      )
        continue;
      const near = clearance({ x, z }, other) < 2.16;
      occupied = near ? occupied + size / count : 0;
      if ((sharedPair && near) || occupied > 8) return true;
    }
  }
  return false;
}
export function inspectPlan(game, link) {
  const { a, b, mode } = link;
  const path = alignment(game, link);
  for (const [i, s] of game.sites.entries()) {
    if (i === a || i === b) continue;
    if (clearance(s, path) < 7.7)
      return "Трасса проходит через объект «" + s.name + "»";
  }
  for (const other of game.links) {
    const paired =
      (a === other.a && b === other.b) || (a === other.b && b === other.a);
    if (paired && other.mode === mode) return "Этот участок уже построен";
    if (overlaps(path, alignment(game, other), paired)) {
      return other.mode === "road"
        ? "Трасса накладывается на дорогу"
        : "Трасса накладывается на рельсы";
    }
  }
  return null;
}

export function construction(game, a, b, mode, bend) {
  let problem;
  function attempt(value) {
    const link = { a, b, mode, bend: value };
    const reason = inspectPlan(game, link);
    if (reason) {
      problem ??= reason;
      return null;
    }
    const distance = length(alignment(game, link));
    return {
      link,
      distance,
      cost: Math.ceil(distance * (mode === "road" ? 3500 : 8000)),
    };
  }
  if (bend !== undefined) {
    const requested = attempt(bend);
    if (requested) return requested;
  } else {
    const straight = attempt(0);
    if (straight) return straight;
    for (let i = 1; i <= 32; i++) {
      const d = (a < b ? i : -i) / 100;
      const proposal = attempt(d) || attempt(-d);
      if (proposal) return proposal;
    }
  }
  throw Error(problem);
}
