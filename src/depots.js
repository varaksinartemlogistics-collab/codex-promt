// Rail depots. A train inside one is off the line: no platform, no track, no
// cargo and no trip costs. `line.depot` says why:
// "recall"  - goes in at its next stop at a station with a free depot place,
// "parked"  - stays until the player sends it out,
// "stabled" - the timetable holds it and another train needs its platform,
// "due"     - back from there; keeps its next platform until it departs.
import {
  assignedPlatform,
  awaitsPlatform,
  leavePlatform,
} from "./platforms.js";
import { dwell, held, targetInterval } from "./schedule.js";
import { inDepot, originIndex } from "./terminals.js";

export const depotCost = 300_000;
export const depotSpaces = 4;

export const depotUsed = (game, index) =>
  game.lines.filter((line) => inDepot(line) && originIndex(line) === index)
    .length;

const free = (game, index) =>
  game.sites[index].depot === true && depotUsed(game, index) < depotSpaces;

export const depotEnds = (game, line) =>
  line.mode === "rail"
    ? [line.a, line.b].filter((index) => game.sites[index].depot)
    : [];

function enter(game, line) {
  if (!line.wait || !free(game, originIndex(line))) return false;
  leavePlatform(line);
  delete line.queuedAt;
  delete line.loadingSince;
  line.depot = "parked";
  line.wait = dwell;
  return true;
}

function find(game, id) {
  const line = game.lines.find((item) => item.id === id && !item.selling);
  if (!line) throw new Error("Линия недоступна");
  return line;
}

export function recall(game, id) {
  const line = find(game, id);
  if (line.depot === "recall" || line.depot === "parked")
    throw new Error("Поезд уже направлен в депо");
  const ends = depotEnds(game, line);
  if (!ends.length) throw new Error("На маршруте нет депо");
  const own = line.depot === "stabled" ? originIndex(line) : -1;
  if (!ends.some((index) => index === own || free(game, index)))
    throw new Error("В депо нет свободных мест");
  line.depot = "recall";
  enter(game, line);
}

export function release(game, id) {
  const line = find(game, id);
  if (line.depot !== "recall" && line.depot !== "parked")
    throw new Error("Поезд не в депо");
  if (line.depot === "parked") {
    line.wait = dwell;
    line.arrivedAt = game.tick;
    // Time spent parked is neither a round trip nor a gap in the timetable.
    delete line.cycle;
    for (const key of ["departed", "departedBack"])
      if (game.tick - line[key] >= targetInterval(game, line)) delete line[key];
  }
  delete line.depot;
}

// Called for a standing vehicle every tick. True while it has nothing else to do.
export function shunt(game, line) {
  if (line.depot === "parked") return true;
  if (line.depot === "recall") return enter(game, line);
  if (line.depot === "stabled") {
    if (held(game, line)) return true;
    // Without this it could be sent back every time a platform comes free,
    // which is right after a departure, and never leave again.
    line.depot = "due";
    // It keeps its place in the queue: it stepped aside for the others, and
    // going to the back each time could keep it off the platform for good.
    line.arrivedAt ??= game.tick;
    return false;
  }
  if (
    line.depot ||
    line.wait !== 1 ||
    line.platform === undefined ||
    !line.interval
  )
    return false;
  const index = originIndex(line);
  // Stepping aside only helps a train that may use this platform.
  const queue = game.lines.some(
    (other) =>
      awaitsPlatform(other) &&
      originIndex(other) === index &&
      (assignedPlatform(other, index) ?? line.platform) === line.platform,
  );
  if (!queue || !free(game, index) || !held(game, line)) return false;
  // The arrival time stays: it is the train's place in the platform queue.
  delete line.platform;
  delete line.queuedAt;
  line.depot = "stabled";
  return true;
}

export function validDepots(game) {
  const places = game.sites.every(
    (site) =>
      site.depot === undefined ||
      (site.depot === true && site.type !== "junction"),
  );
  return (
    places &&
    game.lines.every((line) => {
      const { depot } = line;
      if (depot === undefined) return true;
      if (!depotEnds(game, line).length) return false;
      if (depot === "recall") return true;
      // "due" ends with the departure, so it only exists on a standing train.
      if (depot === "due") return line.wait > 0;
      if (!inDepot(line)) return false;
      const index = originIndex(line);
      return (
        line.wait > 0 &&
        !line.selling &&
        line.platform === undefined &&
        (line.arrivedAt === undefined || depot === "stabled") &&
        line.queuedAt === undefined &&
        game.sites[index].depot === true &&
        depotUsed(game, index) <= depotSpaces
      );
    })
  );
}
