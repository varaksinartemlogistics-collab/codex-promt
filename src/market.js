import { maxExtraOrders, settlement } from "./cities.js";
import { transferInbound } from "./cargo.js";

import { cargo, cargoFor, city, demand, map } from "./content.js";

const catalogProducts = Object.fromEntries(
  Object.entries(demand).map(([id, { base, daily }]) => [
    id,
    { name: cargo[id].name, base, daily },
  ]),
);
export function productsFor(sites) {
  const available = new Set(sites.map(({ type }) => cargoFor(type)));
  return Object.fromEntries(
    Object.entries(catalogProducts).filter(([id]) => available.has(id)),
  );
}

export const products = productsFor(map.sites);
const marketLimit = (site) =>
  city.marketLimit + settlement(site.population).orders;
export const { residentsPerUnit, handlingFee } = city;

export function maximumRate(type) {
  // 145 is also the bound for deliveries logged by earlier versions.
  return Math.max(
    145,
    cargo[type].factoryRate,
    (catalogProducts[type]?.base ?? 0) +
      2 * (city.marketLimit + maxExtraOrders - 1),
  );
}

export function extraDaily(population) {
  return Math.floor(population / residentsPerUnit);
}

export function daily(city, type) {
  return catalogProducts[type].daily + extraDaily(city.population);
}

export function consume(city) {
  if (!city.supplies) return;
  for (const type of Object.keys(city.supplies)) {
    city.supplies[type] = Math.max(0, city.supplies[type] - daily(city, type));
  }
}

export function market(game, dest, type) {
  const city = game.sites[dest];
  const stock = city.supplies?.[type] ?? 0;
  let inbound = transferInbound(game, dest, type);
  for (const line of game.lines) {
    if (line.via) continue;
    if (
      line.b === dest &&
      !line.returning &&
      cargoFor(game.sites[line.a].type) === type
    )
      inbound += line.load;
  }
  // Legacy saves may already have more than the entire market in transit.
  const open = Math.max(0, marketLimit(city) - stock - inbound);
  return {
    stock,
    inbound,
    open,
    daily: daily(city, type),
    rate: open ? catalogProducts[type].base + 2 * (open - 1) : 0,
  };
}

// A city also pays a fixed handling fee for every unit, whatever the distance:
// a short leg with a small order is not eaten by the trip cost. Game value,
// not from the design document: chosen by measurement (docs/payback.md).

// The next unit pays two roubles less per distance unit. Sum a descending
// series so splitting a load cannot increase its value. Lock at dispatch.
export function orderValue(type, open, load, distance) {
  const average = catalogProducts[type].base + 2 * open - load - 1;
  return Math.floor(load * (distance * average + handlingFee));
}

export function validOrder(game, line) {
  if (line.order === undefined) return true; // pre-market freight in transit
  return (
    !line.passenger &&
    !line.returning &&
    line.load > 0 &&
    game.sites[line.b].type === "city" &&
    Number.isInteger(line.order) &&
    line.order >= line.load &&
    line.order <= marketLimit(game.sites[line.b])
  );
}

export function validSupplies(game, index) {
  const city = game.sites[index];
  const stock = city.supplies;
  if (city.type !== "city") return stock === undefined;
  if (
    stock !== undefined &&
    (!stock || typeof stock !== "object" || Array.isArray(stock))
  )
    return false;
  let total = 0;
  for (const [type, amount] of Object.entries(stock ?? {})) {
    if (
      !Object.hasOwn(catalogProducts, type) ||
      !game.sites.some((site) => cargoFor(site.type) === type) ||
      !Number.isSafeInteger(amount) ||
      amount < 0
    )
      return false;
    total += amount;
  }
  if (total > city.delivered) return false;
  const booked = { ...stock };
  for (const line of game.lines) {
    if (line.b !== index || line.order === undefined) continue;
    const type = cargoFor(game.sites[line.a].type);
    booked[type] = (booked[type] ?? 0) + line.load;
  }
  for (const batch of game.cargo?.batches ?? []) {
    if (batch.transfer && batch.dest === index)
      booked[batch.type] = (booked[batch.type] ?? 0) + batch.units;
  }
  return Object.values(booked).every((n) => n <= marketLimit(city));
}
