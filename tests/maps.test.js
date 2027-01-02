import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { addJunction } from "../src/junctions.js";
import { junctionLimit, mapSize } from "../src/maps.js";
import {
  build,
  buy,
  insertJunction,
  newGame,
  route,
  step,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

test("the classic map reads the original save and large maps cover four times the land", () => {
  const legacy = decode(
    readFileSync(
      new URL("./fixtures/legacy-save.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(legacy.size, undefined);
  assert.equal(legacy.sites.length, 9);
  assert.equal((mapSize("xl").scale / mapSize().scale) ** 2, 4);
  assert.equal(junctionLimit("xl"), 4 * junctionLimit());
  assert.throws(() => newGame(1950, { size: "constructor" }), /размер карты/);
});

test("expanded routes take passengers, accept outer junctions and survive a save", () => {
  const game = newGame(1950, { size: "xl" });
  assert.equal(game.sites.length, 24);
  assert.deepEqual(game, newGame(1950, { size: "xl" }));
  assert.throws(() => addJunction(newGame(1950), "rail", { x: 104, z: 2 }));
  const town = game.sites.findIndex(({ name }) => name === "Заозёрск");
  const dest = game.sites.findIndex(({ name }) => name === "Новоозёрный");
  const line = buy(game, town, dest, "road");
  for (let i = 0; i < 1200; i++) step(game);
  assert.ok(line.trips > 0);
  assert.ok(line.profit > 0);
  assert.deepEqual(route(game, town, dest, "road"), line.path);
  const a = addJunction(game, "rail", { x: 101, z: 4 });
  const b = addJunction(game, "rail", { x: 119, z: 3 });
  const link = build(game, a, b, "rail", 0.18);
  const { b: mid } = insertJunction(game, link, 0.5);
  assert.deepEqual(route(game, a, b, "rail"), [a, mid, b]);
  assert.deepEqual(decode(encode(game)), game);
});

test("large maps can host the steel chain while retaining regional site indices", () => {
  const size = "xl";
  const large = newGame(1950, { size });
  const combined = newGame(1950, { size, scenario: "industrial" });
  assert.equal(combined.sites.length, large.sites.length + 4);
  assert.deepEqual(
    combined.sites
      .slice(0, large.sites.length)
      .map(({ name, x, z }) => [name, x, z]),
    large.sites.map(({ name, x, z }) => [name, x, z]),
  );
  assert.ok(combined.links.length > 5);
  for (const link of combined.links)
    assert.ok(
      large.links.some(
        ({ a, b, mode }) => link.a === a && link.b === b && link.mode === mode,
      ),
    );
  assert.deepEqual(decode(encode(combined)), combined);
});
