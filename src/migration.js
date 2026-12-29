import { construction, inspectPlan } from "./planning.js";
import { length, segment } from "./alignment.js";

// Older format-1 networks allowed both modes on a single centreline. Isolate
// just this pair so an unrelated legacy obstruction cannot trigger a reroute.
// Either construction order is valid for networks created with current rules.
function overlap(sites, rail, road) {
  const localSites = [sites[rail.a], sites[rail.b]];
  const track = { ...rail, a: 0, b: 1 };
  const pavement =
    road.a === rail.a ? { ...road, a: 0, b: 1 } : { ...road, a: 1, b: 0 };
  return (
    inspectPlan({ sites: localSites, links: [pavement] }, track) &&
    inspectPlan({ sites: localSites, links: [track] }, pavement)
  );
}

function bypass(network, index) {
  const { a, b, mode } = network.links[index];
  const remaining = network.links.filter((_, i) => i !== index);
  try {
    const { link } = construction(
      { sites: network.sites, links: remaining },
      a,
      b,
      mode,
    );
    network.links[index] = { ...network.links[index], bend: link.bend };
    return true;
  } catch {
    // A dense legacy network may leave no legal corridor. Never delete an
    // existing connection or cancel a trip just to separate the models.
    return false;
  }
}

// Take only an already validated game. Never use build() or buy() here:
// migration must not issue charges, recalculate itineraries or load vehicles.
export function separateLegacyLinks(game) {
  const pending = [];
  game.links.forEach((rail, i) => {
    if (rail.mode !== "rail") return;
    const j = game.links.findIndex(
      (r) =>
        r.mode === "road" &&
        ((r.a === rail.a && r.b === rail.b) ||
          (r.a === rail.b && r.b === rail.a)),
    );
    if (j !== -1 && overlap(game.sites, rail, game.links[j]))
      pending.push([i, j]);
  });
  if (!pending.length) return game;
  const network = { ...game, links: [...game.links] };
  // A later bypass may unblock an earlier pair. Only retry failures, and
  // only while the number of unresolved pairs strictly decreases.
  let previous;
  do {
    previous = pending.length;
    for (let i = pending.length - 1; i >= 0; i--) {
      const [rail, road] = pending[i];
      if (bypass(network, rail) || bypass(network, road)) pending.splice(i, 1);
    }
  } while (pending.length && pending.length < previous);
  network.lines = game.lines.map((line) => {
    // Match service() exactly: reversing a curved segment can change
    // floating-point summation, as can summing a flattened itinerary.
    const total = line.path
      .slice(1)
      .reduce(
        (sum, to, i) =>
          sum + length(segment(network, line.path[i], to, line.mode)),
        0,
      );
    if (total === line.length) return line;
    return {
      ...line,
      length: total,
      distance: (line.distance / line.length) * total,
    };
  });
  return network;
}
