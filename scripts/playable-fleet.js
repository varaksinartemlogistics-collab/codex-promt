import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { addJunction } from "../src/junctions.js";
import {
  addVehicle,
  build,
  buy,
  demolish,
  newGame,
  step,
  upgradeTerminal,
} from "../src/sim.js";
import { encode } from "../src/storage.js";

// Fit long, independent passenger routes into the ordinary XL map. This is
// a motion stress test, not a recommendation for profitable line design.
function rows(count, start, pitch, a, b, vertical = false) {
  return Array.from({ length: count }, (_, i) => {
    const row = start + pitch * i;
    return (i % 2 ? [b, a] : [a, b]).map((x) =>
      vertical ? [row, x] : [x, row],
    );
  }).flat();
}

const routes = [
  [
    9,
    12,
    [-57, -82],
    [-122, -82],
    [-122, 76],
    ...rows(4, -115, 7, 76, -76, true),
    [-94, 82],
    [-48, 82],
  ],
  [6, 15, ...rows(9, -33, -6, -46, 15), [50, -81]],
  [3, 21, ...rows(5, -16, 6, 52, 122), [122, 14], [86, 14]],
  [
    0,
    20,
    [-4, 32],
    [-66, 32],
    [-66, 39],
    [15, 39],
    ...rows(4, 61, 6, 15, -38),
    [40, 79],
    [40, 30],
  ],
];

export function playableFleet() {
  const game = newGame(1950, { size: "xl" });
  const grant = 1_000_000_000;
  game.balance += grant;
  game.ledger.push({ tick: 0, label: "Тестовый взнос", amount: grant });
  for (const link of [...game.links]) demolish(game, link);
  for (const [a, b, ...points] of routes) {
    let previous = a;
    for (const [x, z] of points) {
      const next = addJunction(game, "road", { x, z });
      build(game, previous, next, "road", 0);
      previous = next;
    }
    build(game, previous, b, "road", 0);
    upgradeTerminal(game, a);
    upgradeTerminal(game, b);
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const line = buy(game, from, to, "road");
      // Leave room for dispatch spacing and station stops on both sides.
      const count = Math.floor(line.length / 4.55);
      for (let i = 1; i < count; i++) addVehicle(game, line.id);
    }
  }
  assert.equal(game.lines.length, 1170);
  // Start at the terminals and let actual loading and dispatch fill the roads.
  for (let i = 0; i < 2800; i++) step(game);
  const file = "artifacts/living-1950-xl.json";
  mkdirSync("artifacts", { recursive: true });
  writeFileSync(file, encode(game));
  return file;
}
