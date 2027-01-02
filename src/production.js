import { passengerArrivals } from "./cities.js";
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

const inputs = Object.fromEntries(
  Object.entries(recipes).map(([type, recipe]) => [
    type,
    Object.entries(recipe.inputs),
  ]),
);
const weights = Object.fromEntries(
  Object.entries(inputs).map(([type, entries]) => [
    type,
    entries.reduce((sum, [, amount]) => sum + amount, 0),
  ]),
);

export const recipeInputs = (site) => inputs[site.type] ?? [];
export const storedInput = (site, type) =>
  recipeInputs(site).length > 1 ? (site.inputByCargo?.[type] ?? 0) : site.input;

// Allocate reserved space in recipe proportions. One abundant resource
// cannot fill the whole warehouse and block the missing ingredient.
export const inputLimit = (site, amount) =>
  Math.floor((warehouseLimit(site) * amount) / weights[site.type]);

export function deliverInput(site, type, amount) {
  if (recipeInputs(site).length > 1) {
    const stock = (site.inputByCargo ??= {});
    stock[type] = (stock[type] ?? 0) + amount;
  }
  site.input += amount;
}

export function validInput(site) {
  const materials = recipeInputs(site);
  const stock = site.inputByCargo;
  if (materials.length < 2)
    return stock === undefined && (materials.length === 1 || site.input === 0);
  if (stock === undefined) return site.input === 0;
  if (!stock || typeof stock !== "object" || Array.isArray(stock)) return false;
  let total = 0;
  for (const [type, amount] of Object.entries(stock)) {
    if (
      !materials.some(([id]) => id === type) ||
      !Number.isSafeInteger(amount) ||
      amount < 0
    )
      return false;
    total += amount;
  }
  return total === site.input;
}

export function produce(game) {
  const arrivals = game.tick % city.passengerInterval === 0;
  const interval = game.tick / city.passengerInterval;
  const limit = arrivals ? passengerLimit(game.sites) : 0;
  for (const [index, site] of game.sites.entries()) {
    if (site.type === "city") {
      if (game.tick % day === 0) consume(site);
      if (!arrivals) continue;
      for (let dest = 0; dest < site.waiting.length; dest++) {
        if (
          dest !== index &&
          game.sites[dest].type === "city" &&
          site.waiting[dest] < limit
        ) {
          const waiting = Math.min(
            limit - site.waiting[dest],
            passengerArrivals(site, game.sites[dest], interval, index + dest),
          );
          site.waiting[dest] += waiting;
          site.stock += waiting;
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
    const materials = recipeInputs(site);
    if (
      !materials.every(
        ([type, required]) => storedInput(site, type) >= required,
      )
    )
      continue;
    for (const [type, required] of materials)
      deliverInput(site, type, -required);
    site.stock += recipe.output;
  }
}
