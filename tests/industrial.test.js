import test from "node:test";
import assert from "node:assert/strict";
import { createIndustrialDemo } from "../scripts/industrial-demo.js";
import { newGame, step, validate, warehouseStatus } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

test("steelworks waits for both inputs and reserves space for the bottleneck material", () => {
  const { game, steel } = createIndustrialDemo();
  const works = game.sites[steel];
  works.input = works.delivered = 80;
  works.inputByCargo = { "iron-ore": 80 };
  for (let i = 0; i < 13; i++) step(game);
  assert.equal(works.stock, 0);
  assert.equal(works.input, 80);
  const { materials } = warehouseStatus(game, steel);
  assert.deepEqual(
    materials.map(({ stock, capacity }) => [stock, capacity]),
    [
      [80, 80],
      [0, 40],
    ],
  );
  works.input++;
  works.delivered++;
  works.inputByCargo.coal = 1;
  for (let i = 0; i < 13; i++) step(game);
  assert.equal(works.stock, 1);
  assert.equal(works.input, 78);
  assert.equal(works.inputByCargo.coal, 0);
  assert.equal(works.inputByCargo["iron-ore"], 78);
  const corrupt = structuredClone(game);
  corrupt.sites[steel].inputByCargo["iron-ore"]++;
  assert.throws(() => validate(corrupt));
  assert.doesNotThrow(() => encode(game));
});

test("road-to-rail ore, steel and equipment reach the city with no lost batches", () => {
  const { game, city, steel } = createIndustrialDemo();
  assert.deepEqual(
    game.lines.map(({ vehicle, capacity }) => [vehicle, capacity]),
    [
      ["dump-truck", 10],
      ["ore-train", 36],
      ["dump-truck", 10],
      ["flatbed-train", 30],
      ["flatbed-truck", 9],
    ],
  );
  assert.equal(decode(encode(game)).scenario, "industrial");
  assert.throws(() => newGame(1950, { scenario: "missing" }));
  let reloaded;
  while (game.tick < 12000) {
    step(game);
    if (!reloaded && game.sites[steel].inputByCargo?.coal > 0) {
      reloaded = decode(encode(game));
      assert.deepEqual(reloaded.sites[steel], game.sites[steel]);
    } else if (reloaded) step(reloaded);
  }
  assert.ok(reloaded);
  assert.deepEqual(reloaded, game);
  assert.ok(game.sites[city].delivered > 100);
  assert.ok(game.sites[city].population > 2100);
  assert.ok(game.balance > 5_000_000);
  assert.ok(
    game.cargo.batches.some((batch) => batch.transfer) ||
      game.cargo.log.some((batch) => batch.transfer),
  );
  assert.equal(game.cargo.lost, 0);
  validate(game);
  const corrupt = structuredClone(game);
  corrupt.lines[0].vehicle = "truck";
  assert.throws(() => validate(corrupt));
});
