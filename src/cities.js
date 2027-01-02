const tiers = [
  { population: 0, name: "Деревня", radius: 5.35, districts: 0, orders: 0 },
  { population: 1000, name: "Посёлок", radius: 6.56, districts: 0, orders: 0 },
  {
    population: 5000,
    name: "Малый город",
    radius: 9.5,
    districts: 1,
    orders: 12,
  },
  {
    population: 25000,
    name: "Средний город",
    radius: 11.25,
    districts: 2,
    orders: 24,
  },
  {
    population: 100000,
    name: "Крупный город",
    radius: 13.5,
    districts: 4,
    orders: 48,
  },
  {
    population: 500000,
    name: "Мегаполис",
    radius: 13.5,
    districts: 4,
    orders: 48,
  },
  {
    population: 3000000,
    name: "Агломерация",
    radius: 13.5,
    districts: 4,
    orders: 48,
  },
];

export const settlement = (population = 1000) =>
  tiers.findLast((tier) => population >= tier.population);

export const maxExtraOrders = tiers.at(-1).orders;

// Add fractional rates by comparing consecutive cumulative totals. The clock
// and pair offset stagger small settlements without storing new save fields.
export function passengerArrivals(origin, dest, interval, phase) {
  const population = Math.min(origin.population, dest.population);
  const rate = Math.min(12, Math.max(1, Math.floor(population / 500)));
  const elapsed = ((interval + phase) % 4) + 4;
  return (
    Math.floor((elapsed * rate) / 4) - Math.floor(((elapsed - 1) * rate) / 4)
  );
}
