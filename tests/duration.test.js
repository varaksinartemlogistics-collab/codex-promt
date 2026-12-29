import { test } from "node:test";
import assert from "node:assert/strict";
import { build, buy, newGame, step, validate } from "../src/sim.js";
import { report } from "../src/finance.js";
import { encode, decode } from "../src/storage.js";
test("century of deliveries, financial reconciliation and save checkpoints", () => {
  let game = newGame(1950);
  build(game, 1, 2, "road");
  build(game, 2, 0, "road");
  buy(game, 1, 2, "road");
  buy(game, 2, 0, "road");
  buy(game, 0, 3, "road");
  const start = Date.UTC(1950, 4, 1);
  for (const months of [1, 12, 120, 600, 1200]) {
    const ticks = (Date.UTC(1950, 4 + months, 1) - start) / 864000;
    while (game.tick < ticks) step(game);
    game = decode(encode(game));
    assert.ok(game.ledger.length < 2048);
    const rows = report(game);
    assert.equal(
      rows.reduce((n, r) => n + r.income - r.expenses + r.assets, 5000000),
      game.balance,
    );
    assert.equal(
      rows.reduce((n, r) => n + r.income - r.expenses, 0),
      game.lines.reduce((n, l) => n + l.profit, 0),
    );
  }
  console.log(
    "100 years",
    game.tick,
    "ticks,",
    game.ledger.length,
    "entries,",
    encode(game).length,
    "characters",
  );
  game.months[Object.keys(game.months)[0]].income++;
  assert.throws(() => validate(game));
});
