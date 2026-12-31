import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  newGame,
  sell,
  step,
  upgradeTerminal,
  validate,
} from "../src/sim.js";
import { encode, decode } from "../src/storage.js";
import { market, orderValue } from "../src/market.js";
import { writeOffBatch, yardCapacity, yardUsed } from "../src/cargo.js";
import { maxDetour, paidReach } from "../src/tranship.js";

// Map 1950. 1 quarry, 2 brick works, 0 and 3 towns. Town 0 is the hub.
function network() {
  const g = newGame(1950);
  for (const [a, b, mode] of [
    [1, 0, "road"],
    [0, 2, "road"],
    [1, 0, "rail"],
    [0, 2, "rail"],
  ])
    if (!g.links.some((l) => l.mode === mode && l.a === a && l.b === b))
      try {
        build(g, a, b, mode);
      } catch (error) {
        assert.match(error.message, /уже построен/);
      }
  return g;
}
const run = (g, ticks, check) => {
  for (let i = 0; i < ticks; i++) {
    step(g);
    check?.();
  }
};
const inWork = (g) => g.cargo.batches.reduce((sum, b) => sum + b.units, 0);
const conserved = (g) =>
  assert.equal(g.cargo.made, g.cargo.delivered + g.cargo.lost + inWork(g));
const income = (g) =>
  g.ledger
    .filter((e) => /^(Камень|Кирпич) №/.test(e.label))
    .reduce((sum, e) => sum + e.amount, 0);
const via = { origin: 1, dest: 2 };
const reach = (g, a, b) =>
  Math.hypot(g.sites[a].x - g.sites[b].x, g.sites[a].z - g.sites[b].z);

test("a direct shipment is a recorded batch and pays the same tariff", () => {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  const line = buy(g, 1, 2, "road");
  run(g, 10);
  const [batch] = g.cargo.batches;
  assert.equal(batch.units, 8);
  assert.equal(batch.line, line.id);
  assert.equal(batch.value, Math.floor(reach(g, 1, 2) * 8 * 95));
  const price = batch.value;
  while (!line.trips) step(g);
  assert.equal(income(g), price);
  assert.deepEqual(
    g.cargo.log[0].history.map((row) => row[1]),
    ["load", "deliver"],
  );
  conserved(g);
});

test("cargo waits at the hub and is paid once, on the final delivery", () => {
  const g = network();
  const feeder = buy(g, 1, 0, "road", via);
  run(g, 4000, () => assert.ok(yardUsed(g, 0) <= yardCapacity(g.sites[0])));
  assert.equal(yardUsed(g, 0), 48);
  assert.equal(g.sites[2].delivered, 0);
  assert.equal(income(g), 0);
  assert.equal(feeder.trips, 6);
  conserved(g);
  // Storage at the receiver is booked for everything on the way.
  const onward = buy(g, 0, 2, "rail", via);
  const copy = decode(encode(g));
  run(g, 3000, () => conserved(g));
  run(copy, 3000);
  assert.deepEqual(copy, g);
  assert.ok(onward.trips > 0 && g.sites[2].delivered > 48);
  const paid = g.cargo.log.every((b) =>
    b.history.some((row) => row[1] === "store"),
  );
  assert.ok(paid);
  assert.ok(income(g) > 0);
  validate(g);
});

test("batches split and consolidate without losing units or value", () => {
  for (const [first, second, event] of [
    ["rail", "road", "split"],
    ["road", "rail", "merge"],
  ]) {
    const g = network();
    const feeder = buy(g, 1, 0, first, via);
    run(g, 1500);
    sell(g, feeder.id);
    run(g, 200);
    const value = () => g.cargo.batches.reduce((sum, b) => sum + b.value, 0);
    const before = { value: value(), units: inWork(g) };
    const onward = buy(g, 0, 2, second, via);
    let seen = false;
    for (let i = 0; i < 4000; i++) {
      step(g);
      conserved(g);
      assert.equal(value() + income(g), before.value);
      seen ||= [...g.cargo.batches, ...g.cargo.log].some((b) =>
        b.history.some((row) => row[1] === event),
      );
      if (onward.load) assert.ok(onward.load <= onward.capacity);
    }
    assert.ok(seen, event);
    assert.equal(g.sites[2].delivered, before.units);
    assert.equal(income(g), before.value);
  }
});

test("unloading takes game time and terminal equipment shortens it", () => {
  const g = network();
  const feeder = buy(g, 1, 0, "road", via);
  while (!feeder.trips) step(g);
  const [batch] = g.cargo.batches;
  assert.equal(batch.ready, g.tick + 20);
  upgradeTerminal(g, 0);
  assert.equal(yardCapacity(g.sites[0]), 96);
  while (feeder.trips < 2) step(g);
  assert.equal(g.cargo.batches.at(-1).ready, g.tick + 10);
});

test("town demand is booked from the first leg until consumption", () => {
  const g = newGame(1950);
  Object.assign(g.sites[2], { stock: 100 });
  build(g, 2, 3, "rail");
  const delivery = { origin: 2, dest: 0 };
  const feeder = buy(g, 2, 3, "rail", delivery);
  const open = market(g, 0, "brick").open;
  run(g, 10);
  assert.equal(market(g, 0, "brick").open, open - feeder.load);
  assert.equal(market(g, 3, "brick").inbound, 0);
  // The chain 2 → 3 → 0 is a long detour, so the tariff is paid over the cap.
  assert.equal(paidReach(g, feeder), maxDetour * reach(g, 2, 0));
  assert.equal(
    g.cargo.batches[0].value,
    orderValue("brick", open, feeder.load, paidReach(g, feeder)),
  );
  while (!feeder.trips) step(g);
  assert.equal(market(g, 0, "brick").inbound, 24);
  buy(g, 3, 0, "road", delivery);
  const population = g.sites[0].population;
  run(g, 600, () => validate(g));
  assert.ok(g.sites[0].population > population);
});

test("a stored batch can only leave the books through a recorded write-off", () => {
  const g = network();
  const feeder = buy(g, 1, 0, "road", via);
  run(g, 10);
  assert.throws(() => writeOffBatch(g, g.cargo.batches[0].id), /нет на складе/);
  while (!feeder.trips) step(g);
  const balance = g.balance;
  writeOffBatch(g, g.cargo.batches[0].id);
  assert.equal(g.balance, balance);
  assert.equal(g.cargo.lost, 8);
  assert.equal(g.cargo.log[0].history.at(-1)[1], "writeoff");
  conserved(g);
  validate(g);
});

test("tampered batches and impossible legs are rejected", () => {
  const g = network();
  assert.throws(() => buy(g, 1, 0, "road", { origin: 0, dest: 2 }));
  assert.throws(() => buy(g, 1, 0, "road", { origin: 1, dest: 0 }));
  assert.throws(() => buy(g, 1, 0, "road"));
  const feeder = buy(g, 1, 0, "road", via);
  while (!feeder.trips) step(g);
  for (const damage of [
    (s) => s.cargo.batches[0].units++,
    (s) => s.cargo.batches.push({ ...s.cargo.batches[0] }),
    (s) => s.cargo.batches.splice(0),
    (s) => (s.cargo.batches[0].hub = 2),
    (s) => (s.cargo.batches[0].dest = 3),
    (s) => (s.cargo.batches[0].history[0][1] = "<img>"),
    (s) => delete s.cargo,
    (s) => (s.cargo.batches[0].value *= 100),
  ]) {
    const copy = structuredClone(g);
    damage(copy);
    assert.throws(() => validate(copy), damage.toString());
  }
});

test("shipments loaded before batches existed still arrive", () => {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  const line = buy(g, 1, 2, "road");
  run(g, 10);
  delete g.cargo;
  const old = decode(encode(g));
  while (!old.lines[0].trips) step(old);
  assert.equal(old.sites[2].delivered, line.load);
  validate(old);
});
