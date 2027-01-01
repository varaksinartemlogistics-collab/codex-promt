import { onBridge } from "./river.js";
import { alignment, length, secondTrackPath } from "./alignment.js";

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

// Both approaches need space for guardrails beyond the edge of the water.
export function bridgeConflict(path, other) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.35);
    for (let j = 0; j <= n; j++) {
      const x = a.x + ((b.x - a.x) * j) / n,
        z = a.z + ((b.z - a.z) * j) / n;
      if (onBridge(x, z, 0.5) && clearance({ x, z }, other) < 2.2) return true;
    }
  }
  return false;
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
          (s) =>
            Math.hypot(s.x - x, s.z - z) < (s.type === "junction" ? 2.4 : 6),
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
// The same checks for a course of its own, such as the second track beside a
// link: the reason it does not fit, or null. `margin` is the room kept from a
// building's centre: a line beside the link may come `gauge` closer than the
// link itself could be built.
export function pathConflict(game, link, path, label = "Трасса", margin = 7.7) {
  for (const [i, s] of game.sites.entries()) {
    if (i === link.a || i === link.b) continue;
    if (clearance(s, path) < (s.type === "junction" ? 2.2 : margin))
      return label + " проходит через объект «" + s.name + "»";
  }
  for (const other of game.links) {
    if (other === link) continue;
    // A road and a railway between the same two points share the corridor.
    const paired =
      (link.a === other.a && link.b === other.b) ||
      (link.a === other.b && link.b === other.a);
    if (paired) continue;
    const paths = [alignment(game, other)];
    if (other.double) paths.push(secondTrackPath(game, other));
    for (const existing of paths) {
      if (bridgeConflict(path, existing) || bridgeConflict(existing, path))
        return "На мосту не хватает места для второго пути";
      if (overlaps(path, existing, false)) {
        return other.mode === "road"
          ? label + " накладывается на дорогу"
          : label + " накладывается на рельсы";
      }
    }
  }
  return null;
}

export function inspectPlan(game, link) {
  const { a, b, mode } = link;
  const path = alignment(game, link);
  for (const [i, s] of game.sites.entries()) {
    if (i === a || i === b) continue;
    if (clearance(s, path) < (s.type === "junction" ? 2.2 : 7.7))
      return "Трасса проходит через объект «" + s.name + "»";
  }
  for (const other of game.links) {
    const paired =
      (a === other.a && b === other.b) || (a === other.b && b === other.a);
    if (paired && other.mode === mode) return "Этот участок уже построен";
    const existing = alignment(game, other);
    if (
      !paired &&
      (bridgeConflict(path, existing) || bridgeConflict(existing, path))
    )
      return "На мосту не хватает места";
    if (overlaps(path, existing, paired)) {
      return other.mode === "road"
        ? "Трасса накладывается на дорогу"
        : "Трасса накладывается на рельсы";
    }
    if (other.double && !paired) {
      const second = secondTrackPath(game, other);
      if (bridgeConflict(path, second) || bridgeConflict(second, path))
        return "На мосту не хватает места рядом со вторым путём";
      if (overlaps(path, second, false))
        return "Трасса накладывается на второй путь";
    }
  }
  return null;
}

export function construction(game, a, b, mode, bend) {
  let problem;
  function attempt(value) {
    const link = { a, b, mode, bend: value };
    let reason;
    try {
      reason = inspectPlan(game, link);
    } catch (error) {
      if (bend !== undefined) throw error;
      // An automatic candidate may leave the map on only one side.
      problem ??= error.message;
      return null;
    }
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
