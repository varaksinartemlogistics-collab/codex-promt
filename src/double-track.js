// A second track on a stretch of railway. The only thing stored is the flag
// `double: true` on the link. Trains of opposite directions then use separate
// tracks of a fully double section (see blocks.js); trains of one direction
// still share one block.
import { alignment } from "./alignment.js";
import { pathConflict } from "./planning.js";

// Game value, not from the design document.
export const doubleTrackCost = 400_000;

// A missing flag means a single track; anything but `true` on railway is
// a damaged save.
export const validDouble = (link) =>
  link.double === undefined || (link.double === true && link.mode === "rail");

export const isDouble = (link) => link?.double === true;

export function railLink(game, a, b) {
  return game.links.find(
    (l) =>
      l.mode === "rail" &&
      ((l.a === a && l.b === b) || (l.a === b && l.b === a)),
  );
}

// Is every link of the path double? A single track anywhere breaks it.
export function doublePath(game, path) {
  if (path.length < 2 || !game.links.some(isDouble)) return false;
  for (let i = 1; i < path.length; i++)
    if (!isDouble(railLink(game, path[i - 1], path[i]))) return false;
  return true;
}

// Why a second track cannot be built on this link, or undefined.
export function doubleProblem(game, link) {
  if (!game.links.includes(link)) return "Участок больше не существует";
  if (link.mode !== "rail")
    return "Второй путь строится только на железной дороге";
  if (isDouble(link)) return "Участок уже двухпутный";
  if (game.balance < doubleTrackCost) return "Недостаточно средств";
  return secondTrackConflict(game, link) ?? undefined;
}

// The drawn second track: the link's own course moved `gauge` to the left of
// the direction A → B, with the turn taken from the neighbouring points (the
// same side as the drawing in src/double-visual.js).
export function secondTrackPath(game, link) {
  const points = alignment(game, link);
  return points.map((p, i) => {
    const prev = points[Math.max(0, i - 1)],
      next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x,
      dz = next.z - prev.z,
      size = Math.hypot(dx, dz) || 1;
    return { x: p.x + (gauge * dz) / size, z: p.z - (gauge * dx) / size };
  });
}

// Does the shifted course fit: no building and no other link on its way?
export function secondTrackConflict(game, link) {
  return pathConflict(
    game,
    link,
    secondTrackPath(game, link),
    "Второй путь",
    7.7 - gauge,
  );
}

// Why the second track cannot be lifted, or undefined. The link, the lines and
// the trains stay: only the flag goes, and with it the separate track.
export function singleProblem(game, link) {
  if (!game.links.includes(link)) return "Участок больше не существует";
  if (link.mode !== "rail")
    return "Второй путь бывает только на железной дороге";
  if (!isDouble(link)) return "Участок и так однопутный";
}

// Sideways shift of a train's point on a double link. Each link has the drawn
// track, used by trains from A to B, and a second one on the left of that
// direction, used by trains from B to A. `s` is the distance from the start of
// the route in the direction of the route's own path; `point` carries the unit
// direction dx, dz of that path.
export const gauge = 1.9,
  taper = 2;
export function doubleShift(game, line, s, point, lengths) {
  if (line.mode !== "rail") return point;
  let from = 0;
  for (let i = 1; i < line.path.length; i++) {
    const size = lengths[i - 1];
    if (s <= from + size || i === line.path.length - 1) {
      const link = railLink(game, line.path[i - 1], line.path[i]);
      if (!isDouble(link)) return point;
      // Where the train sets out on this link: the end of its travel.
      const start = line.returning ? line.path[i] : line.path[i - 1];
      if (start !== link.b) return point;
      // Against the link's own direction: the left of A to B is the right of
      // the path's direction when the path runs from B to A.
      const turn = line.path[i - 1] === link.a ? 1 : -1;
      const k = Math.max(
        0,
        Math.min(1, Math.min(s - from, from + size - s) / taper),
      );
      return {
        ...point,
        x: point.x + turn * gauge * k * point.dz,
        z: point.z - turn * gauge * k * point.dx,
      };
    }
    from += size;
  }
  return point;
}
