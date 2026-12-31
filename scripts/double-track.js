// Number of trips of all trains on Берёзов ↔ Северск through two nodes, with
// both towns always full: without improvements, with a second track on all
// three links without block sections, and with block sections (autoblock).
//
//   node scripts/double-track.js [ticks]
import { setAutoblock } from "../src/blocks.js";
import { addJunction } from "../src/junctions.js";
import { build, buildSecondTrack, buy, newGame, step } from "../src/sim.js";

const ticks = Number(process.argv[2]) || 20_000;

// `long` bends the route through two far nodes: about 95 units instead of 31.
function trips(double, trains, blocks = true, long = false) {
  setAutoblock(blocks);
  const g = newGame(1950);
  g.balance = 100_000_000;
  g.ledger[0].amount = 5_000_000;
  g.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  const near = addJunction(
    g,
    "rail",
    long ? { x: -25, z: 10 } : { x: 7, z: -3 },
  );
  const far = addJunction(
    g,
    "rail",
    long ? { x: -30, z: -25 } : { x: 6, z: -13 },
  );
  const links = [
    build(g, 0, near, "rail", 0),
    build(g, near, far, "rail", 0),
    build(g, far, 6, "rail", 0),
  ];
  links.slice(0, double).forEach((link) => buildSecondTrack(g, link));
  for (let i = 0; i < trains / 2; i++) {
    buy(g, 0, 6, "rail");
    buy(g, 6, 0, "rail");
  }
  for (let t = 0; t < ticks; t++) {
    step(g);
    for (const i of [0, 6]) {
      const site = g.sites[i];
      site.waiting[6 - i] = 60;
      site.stock = site.waiting.reduce((a, b) => a + b, 0);
    }
  }
  return g.lines.reduce((n, l) => n + l.trips, 0);
}

for (const long of [false, true]) {
  console.log(
    `\nМаршрут ${long ? "длинный, около 95 ед." : "короткий, 31 ед."}, рейсы за ${ticks} шагов\n`,
  );
  console.log(
    "| Поездов | Без улучшений | Второй путь | Второй путь + автоблокировка |",
  );
  console.log("|---|---|---|---|");
  for (const trains of [2, 4, 6])
    console.log(
      `| ${trains} | ${trips(0, trains, true, long)} | ${trips(3, trains, false, long)} | ${trips(3, trains, true, long)} |`,
    );
}
