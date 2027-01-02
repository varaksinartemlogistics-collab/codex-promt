import { segment, length } from "./alignment.js";
import { signalBlocked } from "./road-signals.js";
import { center } from "./crossings.js";

const separation = 2.4;
const dispatch = 4;
const epsilon = 1e-8;

// Only static path geometry is cached. An in-place distance or direction
// change elsewhere in this tick must immediately be visible to followers.
const routes = new WeakMap();

function legs(game, line) {
  const forward = [],
    backward = [];
  let start = 0;
  for (let i = 1; i < line.path.length; i++) {
    const from = line.path[i - 1],
      to = line.path[i];
    const end =
      i === line.path.length - 1
        ? line.length
        : start + length(segment(game, from, to, "road"));
    forward.push({ from, to, start, end });
    backward.unshift({
      from: to,
      to: from,
      start: line.length - end,
      end: line.length - start,
    });
    start = end;
  }
  const route = { forward, backward, path: line.path, length: line.length };
  routes.set(line, route);
  return route;
}

function leg(game, line, position) {
  // A node cut into the road gives the line a new path in place.
  const cached = routes.get(line);
  const route =
    cached?.path === line.path && cached.length === line.length
      ? cached
      : legs(game, line);
  const path = line.returning ? route.backward : route.forward;
  for (const part of path) if (position < part.end) return part;
  return path.at(-1);
}

function progress(line, distance) {
  const position = center(line, distance);
  return line.returning ? line.length - position : position;
}

// The site after the end of this leg, undefined at the last stop.
function onwards(line, lane) {
  return line.path[line.path.indexOf(lane.to) + (line.returning ? -1 : 1)];
}

function diverges(game, line, lane, target) {
  if (game.sites?.[lane.to]?.type !== "junction") return false;
  const next = line.path.indexOf(lane.to) + (line.returning ? -1 : 1);
  return line.path[next] !== undefined && line.path[next] !== target.to;
}

// Positive means the other centre is in front. Older overlapping vehicles
// separate deterministically, even after restoring a pre-headway save.
function ahead(gap, line, other) {
  return gap > epsilon || (Math.abs(gap) <= epsilon && other.id < line.id);
}

// A possible conflict shares one of the vehicle's current lane endpoints.
// Index route membership at the start of each step. The lists still reference
// live vehicles, so a change of position, direction or wait is observed.
export function roadLinesBySite(lines) {
  const index = new Map();
  for (const line of lines) {
    if (line.mode !== "road") continue;
    for (const site of line.path) {
      const members = index.get(site);
      if (members) members.push(line);
      else index.set(site, [line]);
    }
  }
  return index;
}

function* candidates(game, index, lane, midLink) {
  if (!index) {
    yield* game.lines;
    return;
  }
  yield* index.get(lane.from) ?? [];
  if (midLink) return;
  for (const line of index.get(lane.to) ?? [])
    if (!line.path.includes(lane.from)) yield line;
}

export function holdRoad(
  game,
  line,
  proposedDistance,
  departing = false,
  index,
  checkSignal = (vehicle, next) => signalBlocked(game, vehicle, next),
) {
  if (line.mode !== "road" || game.lines.length < 2) return false;
  const current = progress(line, line.distance);
  const next = progress(line, proposedDistance);
  const lane = leg(game, line, current);
  const toJunction = lane.end - next;
  const midLink = !departing && toJunction >= separation;
  for (const other of candidates(game, index, lane, midLink && !departing)) {
    if (
      other === line ||
      other.mode !== "road" ||
      other.wait ||
      (index && other.selling && !game.lines.includes(other))
    )
      continue;
    // A direct service on another road cannot impede us between stations.
    // Avoid geometry and progress lookups for the common disjoint case.
    if (
      midLink &&
      other.path.length === 2 &&
      (other.path[other.returning ? 1 : 0] !== lane.from ||
        other.path[other.returning ? 0 : 1] !== lane.to)
    )
      continue;
    const position = progress(other, other.distance);
    const target = leg(game, other, position);
    if (lane.from === target.to && lane.to === target.from) continue; // opposing lanes
    if (lane.from === target.from) {
      const along = position - target.start;
      // Only dispatch into a clear station exit. Once moving, vehicles
      // diverging towards different roads are free to leave the junction.
      if (departing && along - (current - lane.start) < dispatch) return true;
      if (
        lane.to === target.to &&
        ahead(along - (current - lane.start), line, other) &&
        along - (next - lane.start) < separation
      )
        return true;
    }
    const remaining = target.end - position;
    if (departing && target.to === lane.from && remaining < separation)
      return true;
    if (toJunction >= separation) continue;
    // Follow across the boundary between links. On converging roads the
    // closest approach clears first, then the lower id for equal distances.
    // Only a vehicle heading down our next road is one we follow. Holding for
    // one that turns elsewhere closes queues at signals into a ring.
    if (
      target.from === lane.to &&
      !diverges(game, line, lane, target) &&
      toJunction + position - target.start < separation
    )
      return true;
    // Oncoming vehicles passing through a node keep their lanes: each leaves
    // by the road the other came in on, so they never merge.
    const passing =
      onwards(line, lane) === target.from &&
      onwards(other, target) === lane.from;
    if (
      target.to === lane.to &&
      lane.from !== target.from &&
      !passing &&
      !checkSignal(other, other.distance + (other.returning ? -0.35 : 0.35)) &&
      ahead(lane.end - current - remaining, line, other)
    )
      return true;
  }
  return false;
}
