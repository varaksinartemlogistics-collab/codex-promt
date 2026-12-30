// Payback of freight chains on map 1950: raw material to its factory and the
// product to a city, with one vehicle or several per leg, short and long
// routes, a transhipment, and the loading wait. Prints a Markdown table.
// `node scripts/payback.js [days]`, 365 by default.
import {
  addVehicle,
  build,
  buy,
  defaultLoadingLimit,
  newGame,
  price,
  step,
} from "../src/sim.js";
import { pathToFileURL } from "node:url";

const day = 100;
const brick = {
  track: [
    [1, 2, "road"],
    [2, 0, "road"],
  ],
};
const wood = {
  track: [
    [7, 8, "road"],
    [8, 0, "road"],
  ],
};

// Legs: [from, to, mode, vehicles, via]. Track that the map lacks is built
// and counted as capital.
export const chains = [
  [
    "Кирпич → Заречье, 58",
    brick,
    [
      [1, 2, "road", 1],
      [2, 3, "road", 1],
    ],
  ],
  [
    "Кирпич → Заречье, 58",
    brick,
    [
      [1, 2, "road", 2],
      [2, 3, "road", 1],
    ],
  ],
  [
    "Кирпич → Заречье, 58",
    brick,
    [
      [1, 2, "road", 1],
      [2, 3, "road", 2],
    ],
  ],
  [
    "Кирпич → Заречье, 58",
    brick,
    [
      [1, 2, "road", 2],
      [2, 3, "road", 4],
    ],
  ],
  [
    "Кирпич → Берёзов, 21",
    brick,
    [
      [1, 2, "road", 1],
      [2, 0, "road", 1],
    ],
  ],
  [
    "Кирпич → Берёзов, 21",
    brick,
    [
      [1, 2, "road", 1],
      [2, 0, "road", 2],
    ],
  ],
  [
    "Кирпич → Берёзов и Заречье",
    brick,
    [
      [1, 2, "road", 2],
      [2, 0, "road", 1],
      [2, 3, "road", 1],
    ],
  ],
  [
    "Кирпич → три города",
    brick,
    [
      [1, 2, "road", 2],
      [2, 0, "road", 1],
      [2, 3, "road", 1],
      [2, 6, "road", 1],
    ],
  ],
  [
    "Мука, поезд к мельнице → Берёзов",
    { track: [[4, 5, "rail"]] },
    [
      [4, 5, "rail", 1],
      [5, 0, "road", 1],
    ],
  ],
  [
    "Мука, авто к мельнице → Берёзов",
    { track: [[4, 5, "road"]] },
    [
      [4, 5, "road", 1],
      [5, 0, "road", 1],
    ],
  ],
  [
    "Доски, лес → лесопилка авто → Берёзов",
    wood,
    [
      [7, 8, "road", 1],
      [8, 0, "road", 1],
    ],
  ],
  [
    "Доски, лес → Заречье (перегрузка) → поезд → лесопилка → Берёзов",
    {
      track: [
        [3, 8, "rail"],
        [8, 0, "road"],
      ],
    },
    [
      [7, 3, "road", 1, { origin: 7, dest: 8 }],
      [3, 8, "rail", 1, { origin: 7, dest: 8 }],
      [8, 0, "road", 1],
    ],
  ],
];

const same = (l, a, b, mode) =>
  l.mode === mode && ((l.a === a && l.b === b) || (l.a === b && l.b === a));

// `wait` is the loading wait on every leg: 0 none, null as the game sets it
// for a new route, a number to force it. `size` is the population of all three cities at the start; 0 keeps the map
// as it is. A larger city is made as the game does it: by earlier deliveries,
// two residents per unit.
export function measure([, plan, legs], days, wait = 0, size = 0) {
  const g = newGame(1950);
  for (const i of [0, 3, 6]) {
    const city = g.sites[i];
    const extra =
      size > city.population ? Math.floor((size - city.population) / 2) : 0;
    city.delivered += extra;
    city.population += 2 * extra;
  }
  const before = g.balance;
  for (const [a, b, mode] of plan.track)
    if (!g.links.some((l) => same(l, a, b, mode))) build(g, a, b, mode);
  const track = before - g.balance;
  const lines = [];
  for (const [a, b, mode, count, via] of legs) {
    const first = buy(g, a, b, mode, via);
    const leg = [first];
    for (let i = 1; i < count; i++) leg.push(addVehicle(g, first.id));
    // null keeps what the game gave the new route; a number sets every vehicle.
    if (wait !== null)
      for (const line of leg)
        if (wait) line.loadingLimit = wait;
        else delete line.loadingLimit;
    lines.push(leg);
  }
  const all = lines.flat();
  const loaded = new Map(all.map((l) => [l, []]));
  const empty = new Map(all.map((l) => [l, true]));
  const towns = [0, 3, 6].map((i) => g.sites[i]);
  const delivered = towns.reduce((s, t) => s + t.delivered, 0);
  for (let t = 0; t < days * day; t++) {
    step(g);
    for (const line of all) {
      if (line.load > 0 && empty.get(line)) loaded.get(line).push(line.load);
      empty.set(line, line.load === 0);
    }
  }
  const fleet = all.reduce((s, l) => s + price(l.mode, l.passenger), 0);
  const perDay = all.reduce((s, l) => s + l.profit, 0) / days;
  const average = (leg) => {
    const loads = leg.flatMap((l) => loaded.get(l));
    return loads.length ? loads.reduce((a, b) => a + b, 0) / loads.length : 0;
  };
  return {
    fleet: legs.map((leg) => leg[3]).join(" + "),
    loads: lines.map((leg) => average(leg).toFixed(1)).join(" / "),
    legProfit: lines.map((leg) => leg.reduce((s, l) => s + l.profit, 0) / days),
    perDay,
    capital: fleet + track,
    payback: perDay > 0 ? (fleet + track) / perDay : Infinity,
    toTowns: (towns.reduce((s, t) => s + t.delivered, 0) - delivered) / days,
  };
}

const rub = (n) => Math.round(n).toLocaleString("ru-RU");
const span = (n) =>
  Number.isFinite(n) ? Math.round(n).toLocaleString("ru-RU") : "не окупается";

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const days = +(process.argv[2] ?? 365);
  // Population of the three cities at the start; 0 is the map as it is.
  const sizes = process.argv.slice(3).map(Number);
  if (!sizes.length) sizes.push(0, 10000);
  console.log(`Карта 1950, ${days} дней с начала игры.`);
  for (const size of sizes) {
    console.log(
      `\n${size ? `Города по ${size.toLocaleString("ru-RU")} жителей` : "Города на старте (2 100–3 400 жителей)"}\n`,
    );
    console.log(
      "| Цепочка | Машин по плечам | Ожидание погрузки | Средняя загрузка по плечам | Итог плеч в день, ₽ | Итог в день, ₽ | Вложено, ₽ | Окупаемость, дней | В города, ед./день |",
    );
    console.log("|---|---|---|---|---|---|---|---|---|");
    for (const chain of chains)
      for (const wait of [0, null]) {
        const r = measure(chain, days, wait, size);
        console.log(
          `| ${chain[0]} | ${r.fleet} | ${wait === null ? defaultLoadingLimit + " шагов" : "нет"} | ${r.loads} | ${r.legProfit.map(rub).join(" / ")} | ${rub(r.perDay)} | ${rub(r.capital)} | ${span(r.payback)} | ${r.toTowns.toFixed(1)} |`,
        );
      }
  }
}
