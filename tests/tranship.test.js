import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  newGame,
  rebuild,
  sell,
  step,
  validate,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { handlingFee, market, orderValue } from "../src/market.js";
import { chainLength, maxDetour, paidReach } from "../src/tranship.js";

const span = (g, a, b) =>
  Math.hypot(g.sites[a].x - g.sites[b].x, g.sites[a].z - g.sites[b].z);
const run = (g, ticks) => {
  for (let i = 0; i < ticks; i++) step(g);
};
const untilBatch = (g, limit = 200) => {
  for (let i = 0; i < limit && !g.cargo?.batches.length; i++) step(g);
  assert.ok(g.cargo?.batches.length, "the feeder has loaded a batch");
  return g.cargo.batches[0];
};

// Brick works 2 → hub 0 → town 3: a nearly straight chain (about 1.1 of the
// straight distance), so the cap does not apply.
function straightChain() {
  const g = newGame(1950);
  build(g, 2, 0, "road");
  g.sites[2].stock = 20;
  return g;
}
const via = { origin: 2, dest: 3 };

test("the cap is one and a half times the straight distance", () => {
  assert.equal(maxDetour, 1.5);
});

test("a transhipment on a direct route is paid by its legs", () => {
  const g = straightChain();
  // Curved legs count by their real length, not by the straight line.
  rebuild(
    g,
    g.links.find((l) => l.a === 0 && l.b === 3),
    0.15,
  );
  rebuild(
    g,
    g.links.find((l) => l.a === 2 && l.b === 0),
    0.15,
  );
  const feeder = buy(g, 2, 0, "road", via);
  const onward = buy(g, 0, 3, "road", via);
  const paid = feeder.length + onward.length;
  const direct = span(g, 2, 3);
  assert.ok(paid > direct && paid < maxDetour * direct);
  assert.equal(chainLength(g, feeder), paid);
  assert.ok(Math.abs(paidReach(g, feeder) - paid) < 1e-9);
  const open = market(g, 3, "brick").open;
  const batch = untilBatch(g);
  assert.equal(batch.units, 8);
  assert.equal(batch.value, orderValue("brick", open, 8, paid));
  validate(g);
});

test("a detour pays no more than the cap", () => {
  const g = newGame(1950);
  build(g, 1, 0, "road");
  build(g, 0, 2, "road");
  const path = { origin: 1, dest: 2 };
  const feeder = buy(g, 1, 0, "road", path);
  buy(g, 0, 2, "road", path);
  const direct = span(g, 1, 2);
  assert.ok(chainLength(g, feeder) > maxDetour * direct);
  assert.ok(Math.abs(paidReach(g, feeder) - maxDetour * direct) < 1e-9);
  const batch = untilBatch(g);
  assert.equal(batch.value, Math.floor(maxDetour * direct * 8 * 95));
  assert.ok(batch.value < Math.floor(chainLength(g, feeder) * 8 * 95));
  validate(g);
});

test("the price is fixed at the first loading, not at delivery", () => {
  const g = straightChain();
  const feeder = buy(g, 2, 0, "road", via);
  const batch = untilBatch(g);
  const price = batch.value;
  // One batch only: the feeder unloads at the hub and is sold.
  g.sites[2].stock = 0;
  while (!feeder.trips) step(g);
  sell(g, feeder.id);
  // A later curved onward line does not change what is already being carried.
  rebuild(
    g,
    g.links.find((l) => l.a === 0 && l.b === 3),
    0.15,
  );
  const onward = buy(g, 0, 3, "road", via);
  assert.ok(chainLength(g, feeder) > feeder.length + span(g, 0, 3));
  run(g, 4000);
  assert.ok(onward.trips > 0);
  assert.equal(batch.value, price);
  const income = g.ledger
    .filter((e) => /^Кирпич №/.test(e.label))
    .reduce((sum, e) => sum + e.amount, 0);
  assert.equal(income, price);
  validate(g);
});

test("save and load keep the capped value and pay it once", () => {
  const g = newGame(1950);
  build(g, 1, 0, "road");
  build(g, 0, 2, "road");
  const path = { origin: 1, dest: 2 };
  const feeder = buy(g, 1, 0, "road", path);
  buy(g, 0, 2, "road", path);
  const batch = untilBatch(g);
  const copy = decode(encode(g));
  assert.equal(copy.cargo.batches[0].value, batch.value);
  // One batch only, so the delivery pays exactly its recorded value.
  g.sites[1].stock = 0;
  copy.sites[1].stock = 0;
  while (!feeder.trips) step(g);
  const left = copy.lines.find((l) => l.id === feeder.id);
  while (!left.trips) step(copy);
  sell(g, feeder.id);
  sell(copy, feeder.id);
  run(g, 4000);
  run(copy, 4000);
  assert.deepEqual(copy, g);
  const income = g.ledger
    .filter((e) => /^Камень №/.test(e.label))
    .reduce((sum, e) => sum + e.amount, 0);
  assert.equal(income, batch.value);
  validate(g);
});

test("validation accepts a value within the cap and rejects an inflated one", () => {
  const g = straightChain();
  buy(g, 2, 0, "road", via);
  buy(g, 0, 3, "road", via);
  untilBatch(g);
  const bound =
    g.cargo.batches[0].units *
    (span(g, 2, 3) * 145 * maxDetour + handlingFee + 1);
  const up = structuredClone(g);
  up.cargo.batches[0].value = Math.floor(bound * 0.9);
  validate(up);
  const down = structuredClone(g);
  down.cargo.batches[0].value = Math.floor(bound * 1.1);
  assert.throws(() => validate(down), /Повреждены партии грузов/);
});
