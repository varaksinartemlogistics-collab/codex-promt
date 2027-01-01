// Train composition. A rail set is a locomotive and three wagons; one or two more
// fit between stations whose platforms were lengthened. Every extra wagon carries
// a standard wagon's load and adds a fifth to the cost of a trip.
//
// `line.wagons` is what the train has now (absent for the standard three).
// `line.wagonsNext` is an order that waits for the next terminal, so that a
// train on the line never changes its length under the block reservation.

import { infrastructure, vehicleFor } from "./content.js";

export const { baseWagons, maxWagons, wagonCost, extensionCost } =
  infrastructure.rail;

export const wagons = (line) => line.wagons ?? baseWagons;
// What the train will have once the pending order is carried out.
export const orderedWagons = (line) => line.wagonsNext ?? wagons(line);
export const wagonLoad = (line) => vehicleFor("rail", line.passenger).load;

export const fitsLong = (game, line) =>
  [line.a, line.b].every((index) => game.sites[index].longPlatforms === true);

// Money paid back for wagons beyond the standard set.
export const wagonResale = (count) => count * wagonCost * 0.6;

export function applyOrder(line) {
  const count = line.wagonsNext;
  if (count === undefined) return;
  delete line.wagonsNext;
  if (count === baseWagons) delete line.wagons;
  else line.wagons = count;
  line.capacity = count * wagonLoad(line);
}

const long = (count) =>
  Number.isInteger(count) && count > baseWagons && count <= maxWagons;

export function validConsists(game) {
  const places = game.sites.every(
    (site) =>
      site.longPlatforms === undefined ||
      (site.longPlatforms === true && site.type !== "junction"),
  );
  return (
    places &&
    game.lines.every((line) => {
      const { wagons: now, wagonsNext: next } = line;
      if (now === undefined && next === undefined) return true;
      if (line.mode !== "rail") return false;
      if (now !== undefined && !long(now)) return false;
      // An order only waits while the train is away from its terminals.
      if (
        next !== undefined &&
        !(
          (next === baseWagons || long(next)) &&
          next !== wagons(line) &&
          !line.wait
        )
      )
        return false;
      return Math.max(wagons(line), next ?? 0) === baseWagons
        ? true
        : fitsLong(game, line);
    })
  );
}
