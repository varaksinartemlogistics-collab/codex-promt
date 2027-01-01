// Departure intervals. A route is every vehicle with the same mode, path and
// transfer. Only each vehicle's own departures are stored; the rest is derived.
import { terminalInterval } from "./terminals.js";
import { platforms } from "./platforms.js";
import { lineVehicle, vehicleFor } from "./content.js";

export const dwell = 10;
export const day = 100;
// 0 sends a vehicle as soon as it is ready, "even" spreads the fleet over the
// round trip, a number is the shortest gap in ticks between two departures.
export const intervals = [0, "even", 25, 50, 100, 200];
export const titleLimit = 40;
export const speed = (mode, passenger) => vehicleFor(mode, passenger).speed;

export function sameRoute(a, b) {
  return (
    a.mode === b.mode &&
    a.via?.origin === b.via?.origin &&
    a.via?.dest === b.via?.dest &&
    a.path.length === b.path.length &&
    a.path.every((node, i) => node === b.path[i])
  );
}

// Driving both ways plus the two stops, without any queueing. Deliberately not
// measured: an even interval built on measured trips would feed on its own waits.
export const roundTrip = (line) =>
  2 * (Math.ceil(line.length / lineVehicle(line).speed) + dwell);

const running = (line) => !line.selling && line.depot !== "parked";
const working = (fleet) => fleet.filter(running).length;

const seats = (fleet) =>
  fleet.filter(running).reduce((sum, line) => sum + line.capacity, 0);

export function targetInterval(game, line) {
  if (line.interval !== "even") return line.interval ?? 0;
  const fleet = game.lines.filter((other) => sameRoute(other, line));
  return Math.floor(roundTrip(line) / Math.max(1, working(fleet)));
}

// Passengers are spaced at both ends, freight only where it loads: holding an
// empty vehicle at the receiver would just delay the next load.
const spaced = (line) => line.passenger || !line.returning;
const field = (line) => (line.returning ? "departedBack" : "departed");

// True while a ready vehicle has to stay at its terminal for the timetable.
export function held(game, line) {
  if (!line.interval || !spaced(line)) return false;
  const gap = targetInterval(game, line);
  const key = field(line);
  const own = line[key] ?? -1;
  return game.lines.some((other) => {
    if (!sameRoute(other, line)) return false;
    if (other[key] !== undefined && game.tick - other[key] < gap) return true;
    // Turns go round: a vehicle ready here that left longer ago goes first,
    // otherwise the lowest number could take every departure.
    if (other === line || other.wait !== 1) return false;
    // Without a platform it is not ready yet, unless it waits in the depot.
    if (
      other.mode === "rail" &&
      other.platform === undefined &&
      other.depot !== "stabled"
    )
      return false;
    if (other.returning !== line.returning) return false;
    const theirs = other[key] ?? -1;
    return theirs < own || (theirs === own && other.id < line.id);
  });
}

export function recordDeparture(game, line) {
  if (!spaced(line)) return;
  if (!line.returning) {
    if (line.departed !== undefined) line.cycle = game.tick - line.departed;
    let last;
    for (const other of game.lines)
      if (other.departed !== undefined && sameRoute(other, line))
        last = Math.max(last ?? 0, other.departed);
    if (last !== undefined) line.headway = game.tick - last;
  }
  line[field(line)] = game.tick;
}

export function validSchedule(game, line) {
  const { title } = line;
  if (
    title !== undefined &&
    !(
      typeof title === "string" &&
      title &&
      title === title.trim() &&
      title.length <= titleLimit
    )
  )
    return false;
  if (
    line.interval !== undefined &&
    !intervals.slice(1).includes(line.interval)
  )
    return false;
  return ["departed", "departedBack", "cycle", "headway"].every(
    (key) =>
      line[key] === undefined ||
      (Number.isSafeInteger(line[key]) &&
        line[key] >= 0 &&
        line[key] <= game.tick),
  );
}

// One row per route for the line manager.
export function timetable(game) {
  const routes = [];
  for (const line of game.lines) {
    const fleet = routes.find(([first]) => sameRoute(first, line));
    if (fleet) fleet.push(line);
    else routes.push([line]);
  }
  return routes.map((fleet) => {
    const [line] = fleet;
    const count = working(fleet);
    const cycle = roundTrip(line);
    const target = targetInterval(game, line);
    const measured = fleet.map((item) => item.cycle).filter(Boolean);
    const latest = fleet
      .filter((item) => item.headway !== undefined)
      .sort((a, b) => b.departed - a.departed)[0];
    // Departures per tick one way: the fleet, its timetable and the terminal.
    const rate = Math.min(
      count / cycle,
      target ? 1 / target : Infinity,
      1 / terminalInterval(game.sites[line.a], line.mode),
      // A platform holds one train for the whole stop.
      // An assigned platform leaves the route only that one.
      line.mode === "rail"
        ? (line.berths ? 1 : platforms(game.sites[line.a])) / dwell
        : Infinity,
    );
    return {
      fleet,
      line,
      count,
      cycle,
      target,
      actualCycle: measured.length
        ? Math.round(measured.reduce((a, b) => a + b) / measured.length)
        : undefined,
      headway: latest?.headway,
      // Trains of one route may differ in length, so take the average one.
      capacity: Math.floor((seats(fleet) / Math.max(1, count)) * rate * day),
      needed:
        typeof line.interval === "number"
          ? Math.ceil(cycle / line.interval)
          : undefined,
    };
  });
}
