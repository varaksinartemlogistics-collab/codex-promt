import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newGame,
  build,
  buy,
  quote,
  price,
  sell,
  step,
  validate,
} from "../src/sim.js";

function run(g, n) {
  for (let i = 0; i < n; i++) step(g);
  validate(g);
}

test("invalid actions are atomic", () => {
  const g = newGame();
  build(g, 1, 2, "road");
  const before = structuredClone(g);
  assert.throws(() => build(g, 2, 1, "road"));
  assert.throws(() => buy(g, 1, 2, "rail"));
  assert.throws(() => buy(g, 2, 1, "road"));
  assert.throws(() => sell(g, 1));
  assert.throws(() => build(g, 2, 3, "sea"));
  assert.deepEqual(g, before);
  g.balance = 0;
  assert.throws(() => buy(g, 1, 2, "road"));
  assert.throws(() => build(g, 2, 3, "road"));
});

test("construction and purchase reserve money, sale in transit waits for unloading", () => {
  const g = newGame(42);
  const expected = g.balance - quote(g, 1, 2, "road") - price("road", false);
  build(g, 1, 2, "road");
  const l = buy(g, 1, 2, "road");
  assert.equal(g.balance, expected);
  run(g, 9);
  assert.equal(l.load, 0);
  run(g, 5);
  assert.equal(l.load, 8);
  sell(g, l.id);
  assert.equal(g.lines.length, 1);
  run(g, 100);
  assert.equal(g.lines.length, 0);
  assert.equal(g.sites[2].delivered, 8);
  assert.equal(g.sites[2].stock + g.sites[2].input, 8);
  assert.equal(g.balance, expected + l.profit + 0.6 * price("road", false));
});

test("three supply chains convert input into material deliveries and growth without losses", () => {
  for (const seed of [0, 1, 11, 2147483647]) {
    const g = newGame(seed);
    for (const i of [0, 3, 6]) {
      build(g, i + 1, i + 2, "road");
      build(g, i + 2, i, "rail");
      buy(g, i + 1, i + 2, "road");
      buy(g, i + 2, i, "rail");
    }
    run(g, 1000);
    for (const i of [0, 3, 6]) {
      const city = g.sites[i],
        processor = g.sites[i + 2];
      assert.ok(city.delivered > 0);
      assert.ok(city.population > newGame(seed).sites[i].population);
      assert.equal(
        processor.delivered,
        processor.input +
          processor.stock +
          g.lines.find((l) => l.b === i).load +
          city.delivered,
      );
    }
  }
});

test("multiple trains cannot overflow the processor or generate unbounded stock", () => {
  const g = newGame();
  build(g, 1, 2, "rail");
  for (let i = 0; i < 7; i++) buy(g, 1, 2, "rail");
  run(g, 5000);
  assert.equal(g.sites[2].delivered, 240);
  assert.equal(g.sites[2].input, 120);
  assert.equal(g.sites[2].stock, 120);
});

test("passengers travel both ways and saved games resume identically", () => {
  const g = newGame(18);
  build(g, 0, 3, "rail");
  const l = buy(g, 0, 3, "rail");
  run(g, 27);
  const saved = validate(JSON.parse(JSON.stringify(g)));
  run(g, 200);
  run(saved, 200);
  assert.deepEqual(saved, g);
  assert.ok(l.trips >= 2 && l.profit > 0);
});

test("longer paths add cost, never extra income", () => {
  const g = newGame();
  build(g, 1, 0, "road");
  build(g, 0, 2, "road");
  const indirect = buy(g, 1, 2, "road");
  assert.deepEqual(indirect.path, [1, 0, 2]);
  build(g, 1, 2, "road");
  const direct = buy(g, 1, 2, "road");
  assert.deepEqual(direct.path, [1, 2]);
  run(g, 200);
  const amounts = g.ledger
    .filter((e) => e.label.startsWith("Камень"))
    .map((e) => e.amount);
  assert.ok(amounts.length >= 2);
  assert.equal(new Set(amounts).size, 1);
  assert.ok(indirect.profit < direct.profit);
});

test("reject inconsistent financial, network and cargo data", () => {
  const g = newGame();
  build(g, 1, 2, "road");
  buy(g, 1, 2, "road");
  for (const corrupt of [
    (x) => x.balance++,
    (x) => x.links.pop(),
    (x) => (x.lines[0].load = -1),
    (x) => (x.sites[1].stock = 9999),
    (x) => x.sites[0].waiting[3]++,
    (x) => (x.lines[0].distance = Infinity),
    (x) => x.version++,
  ]) {
    const bad = structuredClone(g);
    corrupt(bad);
    assert.throws(() => validate(bad));
  }
});
