import assert from "node:assert/strict";
import test from "node:test";
import { build, buy, newGame, step, validate } from "../src/sim.js";
import { consume, daily, extraDaily, market, products } from "../src/market.js";
import { decode, encode } from "../src/storage.js";

// A larger city is made as the game does it: earlier deliveries, 2 residents each.
function grow(game, index, population) {
  const city = game.sites[index];
  const units = Math.floor((population - city.population) / 2);
  city.delivered += units;
  city.population += 2 * units;
  return city;
}

test("consumption grows by one unit per 3 000 residents without a ceiling", () => {
  const expected = [
    [0, 0],
    [2999, 0],
    [3000, 1],
    [5999, 1],
    [6000, 2],
    [10000, 3],
    [50000, 16],
  ];
  for (const [population, extra] of expected)
    assert.equal(extraDaily(population), extra, `${population} residents`);
  assert.equal(daily({ population: 50000 }, "brick"), 18);
  assert.equal(daily({ population: 10000 }, "mill"), 6);
  assert.equal(daily({ population: 0 }, "sawmill"), 2);
});

test("consumption never falls as population grows and is whole", () => {
  let last = -1;
  for (let population = 0; population <= 60000; population += 50) {
    const extra = extraDaily(population);
    assert.ok(Number.isInteger(extra) && extra >= last, population);
    last = extra;
  }
});

test("below 9 000 residents the old +2 cap gives the same result", () => {
  for (let population = 0; population < 9000; population += 25)
    assert.equal(
      extraDaily(population),
      Math.min(2, Math.floor(population / 3000)),
      population,
    );
});

test("a city eats its stock by the day's consumption and stops at zero", () => {
  const city = {
    population: 10000,
    supplies: { brick: 20, mill: 4, sawmill: 1 },
  };
  consume(city);
  assert.deepEqual(city.supplies, { brick: 15, mill: 0, sawmill: 0 });
  consume(city);
  assert.deepEqual(city.supplies, { brick: 10, mill: 0, sawmill: 0 });
});

test("the market reports the grown consumption and keeps the 48 unit limit", () => {
  const g = newGame(1950);
  grow(g, 3, 10000);
  const row = market(g, 3, "brick");
  assert.equal(row.daily, 5);
  assert.equal(row.open, 48);
  assert.equal(market(g, 3, "mill").daily, 6);
  // A small city still takes the same few units a day and fills up.
  assert.equal(market(g, 6, "brick").daily, 2);
  g.sites[6].supplies = { brick: 48 };
  g.sites[6].delivered += 48;
  g.sites[6].population += 96;
  assert.equal(market(g, 6, "brick").open, 0);
  assert.equal(market(g, 6, "brick").rate, 0);
  validate(g);
});

test("a big city serves an existing save: stock, orders and reload match", () => {
  const g = newGame(1950);
  grow(g, 3, 10000);
  g.sites[2].stock = 120;
  g.sites[2].delivered = 120;
  g.sites[3].supplies = { brick: 30, mill: 10 };
  g.sites[3].delivered += 40;
  g.sites[3].population += 80;
  const before = g.sites[3].delivered;
  build(g, 2, 0, "road");
  buy(g, 2, 3, "road");
  buy(g, 2, 3, "road");
  for (let i = 0; i < 700; i++) step(g);
  assert.ok(g.sites[3].delivered > before, "the trucks deliver");
  validate(g);
  const restored = decode(encode(g));
  for (let i = 0; i < 1500; i++) {
    step(g);
    step(restored);
  }
  assert.deepEqual(restored, g);
  validate(g);
});

test("a save with a full market on every product loads and stays valid", () => {
  const g = newGame(1950);
  g.sites[0].supplies = { brick: 48, mill: 48, sawmill: 48 };
  g.sites[0].delivered += 144;
  g.sites[0].population += 288;
  validate(g);
  const text = encode(g);
  const restored = decode(text);
  assert.equal(encode(restored), text);
  for (const t of Object.keys(products))
    assert.equal(market(restored, 0, t).open, 0);
  for (let i = 0; i < 100; i++) step(restored);
  assert.equal(
    restored.sites[0].supplies.brick,
    48 - daily(restored.sites[0], "brick"),
  );
});
