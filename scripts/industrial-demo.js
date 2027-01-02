import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { addVehicle, build, buy, newGame, step, validate } from "../src/sim.js";
import { encode } from "../src/storage.js";

export function createIndustrialDemo(expandedFleet = false, size) {
  const game = newGame(1950, { scenario: "industrial", size });
  const ends = Object.fromEntries(
    game.sites.map(({ name }, index) => [name, index]),
  );
  const iron = ends["Железорудная шахта"];
  const coal = ends["Угольная шахта"];
  const steel = ends["Металлургический комбинат"];
  const machinery = ends["Машиностроительный завод"];
  const hub = ends["Северск"];
  const city = ends["Заречье"];
  const via = { origin: iron, dest: steel };
  const routes = [
    [iron, hub, "road", via],
    [hub, steel, "rail", via],
    [coal, steel, "road"],
    [steel, machinery, "rail"],
    [machinery, city, "road"],
  ];
  for (const [a, b, mode] of routes) build(game, a, b, mode);
  for (const route of routes) buy(game, ...route);
  if (expandedFleet) {
    addVehicle(game, game.lines[0].id);
    addVehicle(game, game.lines[4].id);
  }
  return { game, city, steel, machinery };
}

function demo(ticks, expandedFleet, size) {
  const { game, city, steel, machinery } = createIndustrialDemo(
    expandedFleet,
    size,
  );
  const capital = game.ledger[0].amount;
  const investment = capital - game.balance;
  let payback = null;
  let firstEquipment = null;
  for (let i = 0; i < ticks; i++) {
    step(game);
    if (game.tick % 1000 === 0) validate(game);
    if (game.balance >= capital) payback ??= game.tick;
    if (game.sites[city].delivered) firstEquipment ??= game.tick;
  }
  validate(game);
  const result = {
    seed: game.seed,
    ticks,
    vehicles: game.lines.length,
    investment,
    operatingProfit: game.balance - capital + investment,
    paybackTick: payback,
    firstEquipmentTick: firstEquipment,
    deliveredEquipment: game.sites[city].delivered,
    rawMaterialsReceived: game.sites[steel].delivered,
    steelReceived: game.sites[machinery].delivered,
    cargoLost: game.cargo?.lost ?? 0,
    lines: game.lines.map(({ cargo, mode, profit, trips }) => ({
      cargo,
      mode,
      profit,
      trips,
    })),
  };
  return { game, result };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [, , tickArgument = "30000", ...options] = process.argv;
  const ticks = Number(tickArgument);
  if (!Number.isSafeInteger(ticks) || ticks < 0)
    throw new Error("Укажите число шагов симуляции");
  const { game, result } = demo(
    ticks,
    options.includes("--expanded"),
    process.env.MAP_SIZE,
  );
  const file = options.find((argument) => !argument.startsWith("--"));
  if (file) writeFileSync(file, encode(game));
  console.log(JSON.stringify(result, null, 2));
}
