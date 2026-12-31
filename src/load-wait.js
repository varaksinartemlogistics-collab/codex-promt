// Hint for the player: a freight route that leaves incomplete earns more if its
// vehicles wait for a full load. Pure functions over the game state; nothing
// here is saved, the hint is derived from the vehicles themselves.
import { defaultLoadingLimit, setLoadingLimit } from "./sim.js";

// A freight vehicle with no wait that is now driving to the receiver with
// less than a full load.
export const leavesPartial = (line) =>
  !line.passenger &&
  !line.selling &&
  !line.loadingLimit &&
  !line.returning &&
  line.load > 0 &&
  line.load < line.capacity;

// Vehicles of the route that the button would change.
const without = (fleet) =>
  fleet.filter(
    (line) => !line.passenger && !line.selling && !line.loadingLimit,
  );

// `seen` tells that the route has already left incomplete, so the hint does not
// blink off while the vehicle is on its way back. Null when there is nothing to
// suggest: a passenger route, a route that already waits, a route that has not
// left incomplete.
export function loadWaitHint(fleet, seen = false) {
  const ids = without(fleet).map((line) => line.id);
  if (!ids.length) return null;
  if (!seen && !fleet.some(leavesPartial)) return null;
  return {
    ids,
    text: "Транспорт уходит неполным. Если ждать полной загрузки до 24 ч, линия обычно зарабатывает больше.",
    action: "Включить ожидание до 24 ч",
  };
}

// The button: the same setting the vehicle panel offers, on the whole route.
export function enableLoadWait(game, ids) {
  for (const id of ids) setLoadingLimit(game, id, defaultLoadingLimit);
}
