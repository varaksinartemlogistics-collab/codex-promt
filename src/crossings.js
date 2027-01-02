import { alignment } from "./alignment.js";
import { sidingWait } from "./blocks.js";
import { wagons } from "./consist.js";

// Push-pull train dimensions and visual progress, shared with the renderer.
// The simulator runs endpoint to endpoint but models must fit on the track.
export const pitch = 1.86;
// The locomotive and its wagons.
export const cars = (line) => wagons(line) + 1;
const halfTrain = (line) => (pitch * cars(line)) / 2;
// The same for any length of rail set: a longer train reaches further past its
// centre at both ends, but does not jump when wagons are added.
const inset = (line) => (line.mode === "rail" ? pitch * 2 + 3 : 0.82);
export function center(line, distance = line.distance) {
  return inset(line) + distance * (1 - (2 * inset(line)) / line.length);
}
// How far a train has to run, in simulation distance, to move its own length.
export function trainLength(line) {
  return (pitch * cars(line)) / (1 - (2 * inset(line)) / line.length);
}
// The simulation distance at which the centre is drawn `at` units from A.
export function distanceAt(line, at) {
  return (at - inset(line)) / (1 - (2 * inset(line)) / line.length);
}

function measure(game, link) {
  const points = alignment(game, link);
  const parts = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const { x, z } = points[i - 1];
    const dx = points[i].x - x,
      dz = points[i].z - z;
    const size = Math.hypot(dx, dz);
    parts.push({ x, z, dx, dz, size, offset: length });
    length += size;
  }
  return { link, points, parts, length, hits: [] };
}

function station(edge, x, z) {
  const { points } = edge;
  return (
    (points[0].type !== "junction" &&
      Math.hypot(x - points[0].x, z - points[0].z) <= 6) ||
    (points.at(-1).type !== "junction" &&
      Math.hypot(x - points.at(-1).x, z - points.at(-1).z) <= 6)
  );
}

function intersect(road, rail, result) {
  for (const a of road.parts) {
    for (const b of rail.parts) {
      const det = a.dx * b.dz - a.dz * b.dx;
      if (Math.abs(det) < 1e-10) continue;
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const t = (dx * b.dz - dz * b.dx) / det;
      const u = (dx * a.dz - dz * a.dx) / det;
      // Half-open segments assign a hit at a sampled vertex to just one pair.
      if (t < -1e-9 || t >= 1 - 1e-9 || u < -1e-9 || u >= 1 - 1e-9) continue;
      const x = a.x + t * a.dx,
        z = a.z + t * a.dz;
      if (station(road, x, z) || station(rail, x, z)) continue;
      const crossing = {
        x,
        z,
        road: road.link,
        rail: rail.link,
        angle: -Math.atan2(a.dz, a.dx),
      };
      result.push(crossing);
      // Allow for the wider conflict area of an oblique crossing, but never
      // place the stop line inside the adjoining station's platform.
      const clearance = Math.min(3.5, (1.2 * a.size * b.size) / Math.abs(det));
      crossing.gate = clearance;
      road.hits.push({
        crossing,
        at: a.offset + t * a.size,
        margin: 1 + clearance,
      });
      rail.hits.push({
        crossing,
        at: b.offset + u * b.size,
        margin: clearance,
      });
    }
  }
}

// Construction adds immutable links. Caches are derived data only and are
// discarded when the network changes or a different save is loaded.
const networks = new WeakMap();
export function crossings(game) {
  const cached = networks.get(game);
  if (
    cached &&
    cached.edges.length === game.links.length &&
    cached.edges.every((edge, i) => edge.link === game.links[i])
  )
    return cached.points;

  const edges = game.links.map((link) => measure(game, link));
  const points = [];
  const rails = edges.filter((e) => e.link.mode === "rail");
  for (const road of edges) {
    if (road.link.mode === "road")
      for (const rail of rails) intersect(road, rail, points);
  }
  networks.set(game, { edges, points, routes: new WeakMap() });
  return points;
}

// Map each hit to distance along the full route, not just its individual link.
function stops(network, line) {
  if (network.routes.has(line)) return network.routes.get(line);
  const result = [];
  let offset = 0;
  for (let i = 1; i < line.path.length; i++) {
    const a = line.path[i - 1],
      b = line.path[i];
    const edge = network.edges.find(
      ({ link }) =>
        link.mode === line.mode &&
        ((link.a === a && link.b === b) || (link.a === b && link.b === a)),
    );
    for (const hit of edge.hits)
      result.push({
        crossing: hit.crossing,
        margin: hit.margin,
        at: offset + (edge.link.a === a ? hit.at : edge.length - hit.at),
      });
    offset += edge.length;
  }
  network.routes.set(line, result);
  return result;
}

function occupied(game, network, crossing) {
  for (const line of game.lines) {
    // A train held at a siding is still on the track, one queued at a terminal
    // is not.
    if (line.mode !== "rail" || line.wait) continue;
    if (line.queuedAt != null && sidingWait(game, line) === undefined) continue;
    for (const stop of stops(network, line)) {
      const point = stop.crossing;
      if (
        point.rail !== crossing.rail ||
        point.road !== crossing.road ||
        point.x !== crossing.x ||
        point.z !== crossing.z
      )
        continue;
      const ahead = (stop.at - center(line)) * (line.returning ? -1 : 1);
      // Signal before the nose enters, release only once the tail is clear.
      const margin = stop.margin + halfTrain(line);
      if (ahead >= -margin && ahead <= margin + 8) return true;
    }
  }
  return false;
}

export function closed(game, crossing) {
  crossings(game);
  return occupied(game, networks.get(game), crossing);
}

export function crossingCheck(game) {
  crossings(game);
  const network = networks.get(game);
  return (line, proposedDistance) =>
    network.points.length > 0 &&
    blockedOnNetwork(game, network, line, proposedDistance);
}

export function blocked(game, line, proposedDistance) {
  return line.mode === "road" && crossingCheck(game)(line, proposedDistance);
}

function blockedOnNetwork(game, network, line, proposedDistance) {
  const sign = line.returning ? -1 : 1;
  const current = center(line),
    next = center(line, proposedDistance);
  for (const stop of stops(network, line)) {
    // Test the swept movement at the entry line only. A vehicle already on
    // the tracks must keep moving even when the signal turns red.
    if (
      (stop.at - current) * sign >= stop.margin &&
      (stop.at - next) * sign < stop.margin &&
      occupied(game, network, stop.crossing)
    )
      return true;
  }
  return false;
}
