import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { passengerArrivals, settlement } from "../src/cities.js";
import { market } from "../src/market.js";
import { buy, newGame, setLoadingLimit, step } from "../src/sim.js";
import { createSites } from "../src/sites.js";
import { decode, encode } from "../src/storage.js";

test("population determines settlement class and passenger arrivals", () => {
  const cases = [
    [999, "Деревня", 1],
    [1000, "Посёлок", 2],
    [4999, "Посёлок", 9],
    [5000, "Малый город", 10],
    [25000, "Средний город", 12],
    [100000, "Крупный город", 12],
    [500000, "Мегаполис", 12],
    [3000000, "Агломерация", 12],
  ];
  for (const [population, category, arrivals] of cases) {
    const village = { population: 900 },
      town = { population };
    const total = (a, b) =>
      [1, 2, 3, 4].reduce((n, i) => n + passengerArrivals(a, b, i, 3), 0);
    assert.equal(settlement(population).name, category);
    assert.equal(total(town, town), arrivals);
    assert.equal(total(village, town), 1);
  }
});

test("delivery unlocks a larger market, raises consumption, and round-trips through saves", () => {
  let game = newGame(1950);
  const city = game.sites[0];
  city.delivered = (4998 - city.population) / 2;
  city.population = 4998;
  game.sites[5].stock = game.sites[5].delivered = 120;
  const truck = buy(game, 5, 0, "road");
  setLoadingLimit(game, truck.id, 0);
  assert.equal(market(game, 0, "brick").open, 48);
  for (let i = 0; i < 110; i++) step(game);
  assert.ok(city.population >= 5000 && city.population < 6000);
  assert.equal(market(game, 0, "brick").open, 60);
  assert.equal(settlement(city.population).name, "Малый город");
  game = decode(encode(game));
  assert.equal(market(game, 0, "brick").open, 60);
  for (let i = 0; i < 100; i++) step(game);
  assert.ok(game.lines[0].order > 48 || game.lines[0].trips > 1);
  assert.deepEqual(decode(encode(game)), game);
});

test("growth extends local avenues and adds lots beyond the starting footprint", () => {
  const render = (population) =>
    createSites(
      new THREE.Scene(),
      [{ type: "city", x: 0, z: 0, population }],
      1950,
    );
  const footprint = (group) =>
    new THREE.Box3().setFromObject(group).max.length();
  const village = render(900);
  const settlementView = render(3400);
  const small = render(5000);
  const large = render(100000);
  assert.ok(footprint(village) < footprint(settlementView));
  assert.ok(footprint(settlementView) < footprint(small));
  assert.ok(footprint(small) < footprint(large));
  assert.deepEqual(
    small.children.map((mesh) => mesh.instanceMatrix.array),
    render(5000).children.map((mesh) => mesh.instanceMatrix.array),
  );
});
