import { transferInbound } from "./cargo.js";

// Each city can cover up to 48 units of local demand per product.
// Daily consumption grows with population without a ceiling.
export const products = {
  brick: { name: "Кирпич", base: 50, daily: 2 },
  mill: { name: "Мука", base: 44, daily: 3 },
  sawmill: { name: "Доски", base: 48, daily: 2 },
};
const limit = 48;

// Every full 3 000 residents add one unit a day per product. There is no
// ceiling: a larger city takes more, so a second truck or a train can pay.
// Below 9 000 residents the result equals the old rule capped at +2.
export const residentsPerUnit = 3000;

export function extraDaily(population) {
  return Math.floor(population / residentsPerUnit);
}

export function daily(city, type) {
  return products[type].daily + extraDaily(city.population);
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
    if (line.b === dest && !line.returning && game.sites[line.a].type === type)
      inbound += line.load;
  }
  // Legacy saves may already have more than the entire market in transit.
  const open = Math.max(0, limit - stock - inbound);
  return {
    stock,
    inbound,
    open,
    daily: daily(city, type),
    rate: open ? products[type].base + 2 * (open - 1) : 0,
  };
}

// A city also pays a fixed handling fee for every unit, whatever the distance:
// a short leg with a small order is not eaten by the trip cost. Game value,
// not from the design document: chosen by measurement (docs/payback.md).
export const handlingFee = 300;

// The next unit pays two roubles less per distance unit. Sum a descending
// series so splitting a load cannot increase its value. Lock at dispatch.
export function orderValue(type, open, load, distance) {
  const average = products[type].base + 2 * open - load - 1;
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
    line.order <= limit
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
      !Object.hasOwn(products, type) ||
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
    const type = game.sites[line.a].type;
    booked[type] = (booked[type] ?? 0) + line.load;
  }
  for (const batch of game.cargo?.batches ?? []) {
    if (batch.transfer && batch.dest === index)
      booked[batch.type] = (booked[batch.type] ?? 0) + batch.units;
  }
  return Object.values(booked).every((n) => n <= limit);
}
