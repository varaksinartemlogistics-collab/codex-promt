import { city, recipes } from "./content.js";
import { consume } from "./market.js";
import { warehouseLimit } from "./warehouses.js";
import { day } from "./schedule.js";

export function passengerLimit(sites) {
  const count = sites.reduce((n, site) => n + (site.type === "city"), 0);
  return Math.min(
    city.waitingLimit,
    Math.floor(warehouseLimit({}) / Math.max(1, count - 1)),
  );
}

// Existing one-input sites keep the numeric inventory in their saves.
export function produce(game) {
  const limit =
    game.tick % city.passengerInterval === 0 ? passengerLimit(game.sites) : 0;
  for (const [index, site] of game.sites.entries()) {
    if (site.type === "city") {
      if (game.tick % day === 0) consume(site);
      if (game.tick % city.passengerInterval) continue;
      for (let dest = 0; dest < site.waiting.length; dest++) {
        if (
          dest !== index &&
          game.sites[dest].type === "city" &&
          site.waiting[dest] < limit
        ) {
          site.waiting[dest]++;
          site.stock++;
        }
      }
      continue;
    }
    const recipe = recipes[site.type];
    if (
      !recipe ||
      game.tick % recipe.interval ||
      site.stock + recipe.output > warehouseLimit(site)
    )
      continue;
    const required = Object.values(recipe.inputs)[0] ?? 0;
    if (site.input < required) continue;
    site.input -= required;
    site.stock += recipe.output;
  }
}
