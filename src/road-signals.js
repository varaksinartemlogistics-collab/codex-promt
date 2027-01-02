import { alignment } from "./alignment.js";
import { center } from "./crossings.js";
import { defaultGreen } from "./junctions.js";

// Derived geometry only. The phase is a pure function of the saved simulation
// tick; loading a save cannot reset a red light or discard an occupied junction.
const networks = new WeakMap();
export const greenTicks = defaultGreen;
export const clearanceTicks = 12;
// How long into a green an occupied junction still holds the next vehicle.
// Without a limit, queues at close junctions wait on each other forever.
export const yieldTicks = greenTicks / 2;
export const stopMargin = 2.6;
const epsilon = 1e-7;

function measure(game, link) {
  const points = alignment(game, link),
    parts = [];
  let size = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const dx = b.x - a.x,
      dz = b.z - a.z,
      length = Math.hypot(dx, dz);
    if (length) parts.push({ x: a.x, z: a.z, dx, dz, length, offset: size });
    size += length;
  }
  return { link, points, parts, size, hits: [] };
}

export function roadSignals(game) {
  const cached = networks.get(game);
  if (
    cached &&
    cached.links.length === game.links.length &&
    cached.links.every((link, i) => link === game.links[i])
  )
    return cached.signals;
  const edges = game.links
    .filter((link) => link.mode === "road")
    .map((link) => measure(game, link));
  const signals = [];
  function add(x, z, entries) {
    let signal = signals.find((s) => Math.hypot(s.x - x, s.z - z) < epsilon);
    if (!signal) signals.push((signal = { x, z, approaches: [] }));
    for (const { edge, at, dx, dz } of entries) {
      if (signal.approaches.some((a) => a.link === edge.link)) continue;
      const approach = { link: edge.link, at, dx, dz, size: edge.size };
      signal.approaches.push(approach);
      edge.hits.push({ signal, at, approach });
    }
    return signal;
  }
  function terminal(edge, x, z) {
    return [game.sites[edge.link.a], game.sites[edge.link.b]].some(
      (p) => p.type !== "junction" && Math.hypot(p.x - x, p.z - z) <= 6,
    );
  }
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i],
        b = edges[j];
      // Shared network nodes are handled below, not as geometric crossings.
      if ([a.link.a, a.link.b].some((id) => id === b.link.a || id === b.link.b))
        continue;
      for (const p of a.parts)
        for (const q of b.parts) {
          const det = p.dx * q.dz - p.dz * q.dx;
          if (Math.abs(det) < epsilon) continue;
          const dx = q.x - p.x,
            dz = q.z - p.z;
          const t = (dx * q.dz - dz * q.dx) / det;
          const u = (dx * p.dz - dz * p.dx) / det;
          if (
            t < -epsilon ||
            t >= 1 - epsilon ||
            u < -epsilon ||
            u >= 1 - epsilon
          )
            continue;
          const x = p.x + t * p.dx,
            z = p.z + t * p.dz;
          if (terminal(a, x, z) || terminal(b, x, z)) continue;
          add(x, z, [
            {
              edge: a,
              at: p.offset + t * p.length,
              dx: p.dx / p.length,
              dz: p.dz / p.length,
            },
            {
              edge: b,
              at: q.offset + u * q.length,
              dx: q.dx / q.length,
              dz: q.dz / q.length,
            },
          ]);
        }
    }
  game.sites.forEach((site, id) => {
    if (site.type !== "junction") return;
    const incident = edges.filter((e) => e.link.a === id || e.link.b === id);
    if (incident.length < 3) return;
    const signal = add(
      site.x,
      site.z,
      incident.map((edge) => {
        const p = edge.link.a === id ? edge.parts[0] : edge.parts.at(-1);
        return {
          edge,
          at: edge.link.a === id ? 0 : edge.size,
          dx: p.dx / p.length,
          dz: p.dz / p.length,
        };
      }),
    );
    signal.site = id;
  });
  networks.set(game, {
    links: [...game.links],
    edges,
    signals,
    routes: new WeakMap(),
  });
  return signals;
}

function stops(network, line) {
  if (network.routes.has(line)) return network.routes.get(line);
  const result = [];
  let offset = 0;
  for (let i = 1; i < line.path.length; i++) {
    const from = line.path[i - 1],
      to = line.path[i];
    const edge = network.edges.find(
      ({ link }) =>
        (link.a === from && link.b === to) ||
        (link.b === from && link.a === to),
    );
    if (!edge) continue;
    for (const hit of edge.hits) {
      const at = offset + (edge.link.a === from ? hit.at : edge.size - hit.at);
      // Terminal parking is not a movement through a junction.
      if (at < epsilon || at > line.length - epsilon) continue;
      result.push({
        ...hit,
        at,
        forwardEntry: at - offset > epsilon,
        backwardEntry: at - offset < edge.size - epsilon,
      });
    }
    offset += edge.size;
  }
  network.routes.set(line, result);
  return result;
}

// Read from the node every time: changing it needs no new geometry. Without an
// approach the node-wide green is returned; with one, its own green wins.
export function signalGreen(game, signal, approach) {
  const site = game.sites[signal.site];
  if (approach && site?.greens) {
    const other =
      approach.link.a === signal.site ? approach.link.b : approach.link.a;
    if (site.greens[other] !== undefined) return site.greens[other];
  }
  return site?.green ?? greenTicks;
}

// Ticks from the start of the cycle to the start of this approach's green.
export function approachStart(game, signal, approach) {
  let start = 0;
  for (const item of signal.approaches) {
    if (item === approach) break;
    start += signalGreen(game, signal, item) + clearanceTicks;
  }
  return start;
}

// Full cycle: every approach's green plus the clearance after it.
export function cycleTicks(game, signal) {
  let cycle = 0;
  for (const item of signal.approaches)
    cycle += signalGreen(game, signal, item) + clearanceTicks;
  return cycle;
}

// How long this approach has been green at the current tick.
export function approachSince(game, signal, approach) {
  const cycle = cycleTicks(game, signal);
  const phase = (game.tick ?? 0) % cycle;
  const start = approachStart(game, signal, approach);
  return (phase - start + cycle) % cycle;
}

export function greenApproach(game, signal) {
  let phase = (game.tick ?? 0) % cycleTicks(game, signal);
  for (const item of signal.approaches) {
    const green = signalGreen(game, signal, item);
    if (phase < green) return item;
    phase -= green;
    if (phase < clearanceTicks) return null;
    phase -= clearanceTicks;
  }
  return null;
}

function occupied(game, network, signal, vehicle) {
  return game.lines.some(
    (line) =>
      line !== vehicle &&
      line.mode === "road" &&
      !line.wait &&
      stops(network, line).some(
        (stop) =>
          stop.signal === signal &&
          Math.abs(stop.at - center(line)) < stopMargin - epsilon,
      ),
  );
}

export function roadSignalCheck(game) {
  roadSignals(game);
  const network = networks.get(game);
  return (line, proposedDistance) =>
    signalBlockedOnNetwork(game, network, line, proposedDistance);
}

export function signalBlocked(game, line, proposedDistance) {
  return line.mode === "road" && roadSignalCheck(game)(line, proposedDistance);
}

function signalBlockedOnNetwork(game, network, line, proposedDistance) {
  const sign = line.returning ? -1 : 1;
  const current = center(line),
    next = center(line, proposedDistance);
  return stops(network, line).some((stop) => {
    if (!(line.returning ? stop.backwardEntry : stop.forwardEntry))
      return false;
    const ahead = (stop.at - current) * sign;
    if (ahead < stopMargin - epsilon || (stop.at - next) * sign >= stopMargin)
      return false;
    if (greenApproach(game, stop.signal) !== stop.approach) return true;
    const green = signalGreen(game, stop.signal, stop.approach);
    return (
      approachSince(game, stop.signal, stop.approach) < green / 2 &&
      occupied(game, network, stop.signal, line)
    );
  });
}
