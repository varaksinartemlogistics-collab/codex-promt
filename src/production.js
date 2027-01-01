import { city, recipes } from "./content.js";
import { consume } from "./market.js";
import { warehouseLimit } from "./warehouses.js";
import { day } from "./schedule.js";

// Existing one-input sites keep the numeric inventory in their saves.
export function produce(game) {
  for (const [index, site] of game.sites.entries()) {
    if (site.type === "city") {
      if (game.tick % day === 0) consume(site);
      if (game.tick % city.passengerInterval) continue;
      for (let dest = 0; dest < site.waiting.length; dest++) {
        if (
          dest !== index &&
          game.sites[dest].type === "city" &&
          site.waiting[dest] < city.waitingLimit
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
