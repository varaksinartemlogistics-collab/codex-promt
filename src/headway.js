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

// One step only. A vehicle in mid-link only follows its own directed lane.
// Near a merge we also need the incoming and outgoing traffic at the node.
// Update the index immediately, so later vehicles see departures and turns.
export function roadTraffic(game) {
  const lanes = new Map(),
    nodes = [],
    active = new Map();
  const key = ({ from, to }) => from * game.sites.length + to;

  function update(line) {
    const last = active.get(line);
    const current =
      line.wait || (line.selling && !game.lines.includes(line))
        ? undefined
        : leg(game, line, progress(line, line.distance));
    if (last === current) return;
    if (last) {
      lanes.get(key(last)).delete(line);
      nodes[last.from].delete(line);
      nodes[last.to].delete(line);
    }
    if (!current) {
      active.delete(line);
      return;
    }
    active.set(line, current);
    const id = key(current);
    if (!lanes.has(id)) lanes.set(id, new Set());
    lanes.get(id).add(line);
    (nodes[current.from] ??= new Set()).add(line);
    (nodes[current.to] ??= new Set()).add(line);
  }

  for (const line of game.lines)
    if (line.mode === "road" && !line.wait) update(line);

  function candidates(lane, departing, nearEnd) {
    if (!departing)
      return (nearEnd ? nodes[lane.to] : lanes.get(key(lane))) ?? [];
    const exit = nodes[lane.from] ?? [];
    // A very short first leg can put both nodes within reach at dispatch.
    return nearEnd ? [...exit, ...(nodes[lane.to] ?? [])] : exit;
  }
  return { update, candidates, active };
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
  const lane = index?.active.get(line) ?? leg(game, line, current);
  const toJunction = lane.end - next;
  const midLink = !departing && toJunction >= separation;
  const nearby = index
    ? index.candidates(lane, departing, toJunction < separation)
    : game.lines;
  for (const other of nearby) {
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
    const target = index?.active.get(other) ?? leg(game, other, position);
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
