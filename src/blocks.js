// Rail block reservation. Without passing sidings a route is one block, taken
// whole until arrival. A siding splits it: the train takes one section at a
// time and may stand at the siding, one train per direction.
//
// Nothing is stored beyond the train's own position: what a train holds is
// derived from its distance, direction, wait and queuedAt.
import { segment, length } from "./alignment.js";
import { distanceAt, trainLength } from "./crossings.js";
import { isJunction, isSiding } from "./junctions.js";
import { doublePath } from "./double-track.js";
import { awaitsPlatform } from "./platforms.js";
import { lineVehicle } from "./content.js";
import { goesFirst, patience } from "./priority.js";

export { patience, setPatience } from "./priority.js";

const epsilon = 1e-6;

// Switch for the measurement script: without block sections a double track
// takes one train per direction, as in the first slice of the second track.
export let autoblock = true;
export const setAutoblock = (on) => (autoblock = on);

// Distance from A to every node. Links under an assigned route are immutable.
const measured = new WeakMap();
function offsets(game, line) {
  let at = measured.get(line.path);
  if (at) return at;
  at = [0];
  for (let i = 1; i < line.path.length; i++)
    at.push(
      at[i - 1] + length(segment(game, line.path[i - 1], line.path[i], "rail")),
    );
  measured.set(line.path, at);
  return at;
}

const travelled = (line, distance) =>
  line.returning ? line.length - distance : distance;

// Rail topology cannot change during a synchronous simulation step.
export function railStep(game, lines) {
  const edges = new Map();
  for (const link of game.links) {
    if (!link.double) continue;
    if (!edges.has(link.a)) edges.set(link.a, new Set());
    if (!edges.has(link.b)) edges.set(link.b, new Set());
    edges.get(link.a).add(link.b);
    edges.get(link.b).add(link.a);
  }
  return { lines, edges, sections: new WeakMap() };
}

// The route in the direction of travel, cut at sidings. `start` is measured in
// that direction in the units of line.distance, `slot` is the siding track the
// train will stand on at the end of the section.
export function sections(game, line, rail) {
  if (!rail) return measureSections(game, line);
  let routes = rail.sections.get(line);
  if (!routes) rail.sections.set(line, (routes = []));
  const direction = Number(line.returning);
  return (routes[direction] ??= measureSections(game, line, rail));
}

function measureSections(game, line, rail) {
  const last = line.path.length - 1;
  const way = line.returning ? [...line.path].reverse() : line.path;
  const cuts = [0];
  for (let i = 1; i < last; i++) if (isSiding(game.sites[way[i]])) cuts.push(i);
  cuts.push(last);
  return cuts.slice(1).map((end, k) => {
    const first = cuts[k];
    let start = 0;
    if (first) {
      const index = line.returning ? last - first : first;
      start = travelled(line, distanceAt(line, offsets(game, line)[index]));
    }
    const path = way.slice(first, end + 1);
    // A section of double track: opposite trains do not obstruct each other.
    if (
      rail
        ? path.slice(1).every((to, i) => rail.edges.get(path[i])?.has(to))
        : doublePath(game, path)
    ) {
      path.double = true;
      // The last section has no siding at its end: followers may share it,
      // kept apart by block sections.
      if (end === last && autoblock) path.autoblock = true;
    }
    return {
      path,
      start,
      slot: end < last ? way[end] + ">" + way[end + 1] : null,
      autoblock: !!path.autoblock,
    };
  });
}

// Index of the section beginning at, or containing, the current position.
function current(line, route) {
  const position = travelled(line, line.distance);
  let k = 0;
  while (k + 1 < route.length && route[k + 1].start <= position + epsilon) k++;
  return k;
}

// The siding a standing train waits at, or undefined.
export function sidingWait(game, line, rail) {
  if (line.mode !== "rail" || line.wait || line.queuedAt == null) return;
  const route = sections(game, line, rail);
  const k = current(line, route);
  const position = travelled(line, line.distance);
  if (k && Math.abs(position - route[k].start) <= epsilon)
    return route[k].path[0];
}

// What a train occupies now and what it still has to pass.
function holding(game, line, rail) {
  if (line.mode !== "rail" || line.wait) return;
  const route = sections(game, line, rail);
  const k = current(line, route);
  if (line.queuedAt != null) {
    // At a terminal it holds nothing, at a siding only the siding track.
    if (!k) return;
    return {
      held: true,
      tracks: [],
      slots: [route[k - 1].slot],
      rest: route.slice(k),
    };
  }
  const slots = route[k].slot ? [route[k].slot] : [];
  // The siding track just left stays taken until the tail is off it, so that a
  // follower cannot run into the back of the train.
  if (k && travelled(line, line.distance) - route[k].start < trainLength(line))
    slots.push(route[k - 1].slot);
  return {
    held: false,
    tracks: [route[k].path],
    slots,
    rest: route.slice(k + 1),
  };
}

function wanted(game, line, rail) {
  const route = sections(game, line, rail);
  // A queued train stands at the start of the section it asks for.
  const k = current(line, route);
  return { section: route[k], rest: route.slice(k + 1) };
}

export function sharedTrack(first, second) {
  for (let i = 1; i < first.path.length; i++) {
    const j = second.path.indexOf(first.path[i - 1]);
    if (
      j >= 0 &&
      (second.path[j + 1] === first.path[i] ||
        second.path[j - 1] === first.path[i])
    )
      return true;
  }
  return false;
}

// Two sections of double track used in opposite directions: every link they
// share is run the other way round, and every plain junction they share is
// passed straight through by both. Anything else keeps the blocking.
function opposed(game, a, b) {
  for (let i = 1; i < a.length; i++) {
    const j = b.indexOf(a[i - 1]);
    if (j >= 0 && b[j + 1] === a[i]) return false;
  }
  for (let i = 1; i < a.length - 1; i++) {
    const node = a[i];
    if (!isJunction(game.sites[node]) || isSiding(game.sites[node])) continue;
    const j = b.indexOf(node);
    if (
      j > 0 &&
      j < b.length - 1 &&
      (b[j - 1] !== a[i + 1] || b[j + 1] !== a[i - 1])
    )
      return false;
  }
  return true;
}

// Sections exclude each other over a link or a plain junction. A siding has
// its own two tracks and is counted by slot instead.
function overlap(game, a, b) {
  if (a.double && b.double && opposed(game, a, b)) return false;
  return (
    sharedTrack({ path: a }, { path: b }) ||
    a.some(
      (i) =>
        isJunction(game.sites[i]) && !isSiding(game.sites[i]) && b.includes(i),
    )
  );
}

// Block sections of a double track. A section of the last stretch of a route is
// cut into blocks of this length (world units; the longest train, a locomotive
// and five wagons, is 11.2 long). A shorter section is one block. Game value,
// not from the design document: on a route of about 95 units 20 gives twice
// the trips of 40 with six trains (docs/double-track.md).
export const blockLength = 20;

// The same double stretch run the same way: trains on it follow one another
// block by block instead of excluding each other.
export function follows(a, b) {
  return (
    !!a.autoblock &&
    !!b.autoblock &&
    a.length === b.length &&
    a.every((node, i) => node === b[i])
  );
}

function obstructs(game, holder, section) {
  return (
    holder.tracks.some(
      (path) =>
        !follows(path, section.path) && overlap(game, path, section.path),
    ) ||
    (!!section.slot && holder.slots.includes(section.slot))
  );
}

// Simulation distance per world unit on this route.
const scale = (line) => distanceAt(line, 1) - distanceAt(line, 0);
const blockOf = (line, at) => Math.floor(at / (blockLength * scale(line)));

// Where a train in the middle of its section is, counted from the section's
// start. The train is taken to fill the distance behind that point.
function place(game, line, rail) {
  const route = sections(game, line, rail);
  const section = route[current(line, route)];
  return { section, at: travelled(line, line.distance) - section.start };
}

// The train ahead that keeps this one out of the block it is about to enter,
// or undefined. A train may enter a block only when the tail of the train
// ahead has left it. `head` is counted from the start of `section`.
function blockedBy(game, line, section, head, standing, rail) {
  if (!section.autoblock) return;
  const block = blockOf(line, head);
  const own = standing ? 0 : place(game, line, rail).at;
  for (const other of rail?.lines ?? game.lines) {
    if (
      other === line ||
      other.mode !== "rail" ||
      other.wait ||
      (other.selling && !game.lines.includes(other)) ||
      other.queuedAt != null
    )
      continue;
    const { section: there, at } = place(game, other, rail);
    if (!follows(there.path, section.path)) continue;
    if (standing ? at < own : at <= own) continue;
    if (block >= blockOf(other, at - trainLength(other))) return other;
  }
}

// Does this train wait for a block section to be freed ahead of it? Shown in
// the vehicle panel.
export function blockWait(game, line) {
  if (line.mode !== "rail" || line.wait) return false;
  if (line.queuedAt != null) {
    const { section } = wanted(game, line);
    return (
      !!section.autoblock &&
      !others(game, line).some((h) => obstructs(game, h, section)) &&
      !!blockedBy(game, line, section, 0, true)
    );
  }
  const { section, at } = place(game, line);
  return (
    !!section.autoblock &&
    !!blockedBy(game, line, section, at + lineVehicle(line).speed, false)
  );
}

// Lifting the second track of a link: which two trains would then share a
// section? A double section promises that opponents do not obstruct each
// other, and a train already inside keeps what it holds, so the flag may go
// only while no two trains then meet. Read by the "Участки" panel and by
// `removeSecondTrack`. Only compare reservations that the removal changes.
export function liftConflict(game, link) {
  const removed = { path: [link.a, link.b] };
  const held = [];
  const affected = [];
  for (const line of game.lines) {
    const path = holding(game, line)?.tracks[0];
    if (!path) continue;
    const reservation = { line, path };
    held.push(reservation);
    if (path.double && sharedTrack({ path }, removed))
      affected.push(reservation);
  }

  for (const first of affected) {
    // The shallow copy describes a single-track section, without autoblock.
    const single = [...first.path];
    for (const second of held) {
      if (first === second) continue;
      const { path } = second;
      if (
        overlap(game, single, path) &&
        (follows(first.path, path) || !overlap(game, first.path, path))
      )
        return [first.line, second.line];
    }
  }
}

// Banker's check: every train on the line must still be able to finish, one
// after another. Terminals hold any number of trains, so a finished train
// frees everything it had. This is what rules out deadlocks.
function safe(game, trains) {
  if (trains.every(({ rest }) => !rest.length)) return true;
  const left = [...trains];
  while (left.length) {
    const i = left.findIndex((train) =>
      train.rest.every((section) =>
        left.every(
          (other) => other === train || !obstructs(game, other, section),
        ),
      ),
    );
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

function others(game, line, rail) {
  const list = [];
  for (const other of rail?.lines ?? game.lines) {
    if (other === line || (other.selling && !game.lines.includes(other)))
      continue;
    const state = holding(game, other, rail);
    if (state) list.push(state);
  }
  return list;
}

function grant(game, holders, { section, rest }) {
  const next = {
    tracks: [section.path],
    slots: section.slot ? [section.slot] : [],
    rest,
  };
  return safe(game, [...holders, next]);
}

// Does any part of one route take what another one needs?
function interferes(game, first, second) {
  return first.some((a) =>
    second.some(
      (b) => overlap(game, a.path, b.path) || (!!a.slot && a.slot === b.slot),
    ),
  );
}

// A train queued at a terminal holds nothing.
const atTerminal = (game, line, rail) =>
  !!line.wait || sidingWait(game, line, rail) === undefined;

// Does an older queued train keep its turn? Only while nothing but trains
// already moving stand in its way: those always get out of it by themselves.
function claims(game, line, want, rail) {
  const holders = others(game, line, rail);
  const blockers = holders.filter((h) => obstructs(game, h, want.section));
  if (blockers.length) return blockers.every((h) => !h.held);
  return grant(game, holders, want);
}

// Takes the next section and returns true, or leaves the train queued. A
// queued service takes no track and no cargo. A higher priority route goes
// first (src/priority.js), then the oldest request, then id; a train that has
// waited patience ticks is treated as the oldest, so a low priority line does
// not starve. Two rules keep the order free of circles:
// - a train on the line never gives way to one still at a terminal, so the
//   banker's check alone guarantees that somebody on the line can move;
// - between two terminals the order is strict, since neither holds anything
//   another train could be waiting for, and nobody starves at the platform.
export function requestTrack(game, line, rail) {
  line.queuedAt ??= game.tick;
  const want = wanted(game, line, rail);
  const holders = others(game, line, rail);
  if (holders.some((h) => obstructs(game, h, want.section))) return false;
  if (blockedBy(game, line, want.section, 0, true, rail)) return false;
  if (!grant(game, holders, want)) return false;
  const starting = atTerminal(game, line, rail);
  for (const other of rail?.lines ?? game.lines) {
    if (other === line || other.mode !== "rail" || other.queuedAt == null)
      continue;
    if (!goesFirst(game, other, line, other.queuedAt, line.queuedAt)) continue;
    // Outside the station it claims nothing until it gets a platform.
    if (awaitsPlatform(other)) continue;
    const waiting = atTerminal(game, other, rail);
    if (waiting && !starting) continue;
    const claim = wanted(game, other, rail);
    // Between two terminals the one waiting too long goes first, as long as
    // the newer train would use any of its way.
    if (
      waiting &&
      game.tick - other.queuedAt >= patience &&
      interferes(
        game,
        [want.section, ...want.rest],
        [claim.section, ...claim.rest],
      )
    )
      return false;
    const rival =
      overlap(game, claim.section.path, want.section.path) ||
      (!!want.section.slot && claim.section.slot === want.section.slot);
    if (rival && (waiting || claims(game, other, claim, rail))) return false;
  }
  delete line.queuedAt;
  return true;
}

// Called before a train advances. False leaves it standing at a siding.
export function passSidings(game, line, next, rail) {
  if (line.queuedAt != null) return requestTrack(game, line, rail);
  const from = travelled(line, line.distance),
    to = travelled(line, next);
  const route = sections(game, line, rail);
  const boundary = route.find(
    ({ start }) => start > from + epsilon && start <= to + epsilon,
  );
  if (!boundary) {
    // On a block section the train stops short of a block still taken ahead.
    const section = route[current(line, route)];
    if (!section.autoblock) return true;
    return !blockedBy(game, line, section, to - section.start, false, rail);
  }
  line.distance = travelled(line, boundary.start);
  return requestTrack(game, line, rail);
}
