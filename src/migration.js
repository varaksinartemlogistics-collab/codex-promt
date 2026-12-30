import { construction, inspectPlan, bridgeConflict } from "./planning.js";
import { length, segment, alignment } from "./alignment.js";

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
  const { a, b, mode, shape } = network.links[index];
  // The halves of a link cut by a siding cannot be bent anew.
  if (shape) return false;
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
  const paths = game.links.map((l) => alignment(game, l));
  function conflict(i, j, network) {
    const first = network.links[i],
      second = network.links[j];
    if (
      (first.a === second.a && first.b === second.b) ||
      (first.a === second.b && first.b === second.a)
    ) {
      return overlap(network.sites, first, second);
    }
    const a = network === game ? paths[i] : alignment(network, first);
    const b = network === game ? paths[j] : alignment(network, second);
    return bridgeConflict(a, b) || bridgeConflict(b, a);
  }
  for (let i = 1; i < game.links.length; i++)
    for (let j = 0; j < i; j++) {
      if (!conflict(i, j, game)) continue;
      // Keep an existing road when possible. For two roads adjust the newer one.
      pending.push(
        game.links[j].mode === "rail" && game.links[i].mode === "road"
          ? [j, i]
          : [i, j],
      );
    }
  if (!pending.length) return game;
  const network = { ...game, links: [...game.links] };
  // A later bypass may unblock an earlier pair. Only retry failures, and
  // only while the number of unresolved pairs strictly decreases.
  let previous;
  do {
    previous = pending.length;
    for (let i = pending.length - 1; i >= 0; i--) {
      const [first, second] = pending[i];
      if (
        !conflict(first, second, network) ||
        bypass(network, first) ||
        bypass(network, second)
      )
        pending.splice(i, 1);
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
