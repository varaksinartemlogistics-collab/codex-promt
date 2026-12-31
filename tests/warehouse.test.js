import test from "node:test";
import assert from "node:assert/strict";
import { encode, decode } from "../src/storage.js";
import {
  build,
  buy,
  newGame,
  setLoadingLimit,
  step,
  upgradeWarehouse,
  warehouseStatus,
} from "../src/sim.js";
import { report } from "../src/finance.js";

test("inbound cargo reserves space before arrival and survives expansion and reload", () => {
  const g = newGame(1950);
  build(g, 1, 2, "rail");
  build(g, 1, 2, "road");
  Object.assign(g.sites[2], { stock: 120, input: 115, delivered: 115 });
  const a = buy(g, 1, 2, "rail");
  const b = buy(g, 1, 2, "road");
  // Reservation is the point here, not the default wait for a full load.
  for (const line of [a, b]) setLoadingLimit(g, line.id, 0);
  for (let i = 0; i < 10; i++) step(g);
  assert.equal(a.load + b.load, 5);
  assert.equal(warehouseStatus(g, 2).inbound, 5);
  const oldAssets = report(g)[0].assets;
  upgradeWarehouse(g, 2);
  assert.equal(report(g)[0].assets, oldAssets - 240_000);
  assert.equal(warehouseStatus(g, 2).capacity, 200);
  assert.equal(warehouseStatus(g, 2).input, 115);
  assert.equal(warehouseStatus(g, 2).inbound, 5);
  const restored = decode(encode(g));
  for (let i = 0; i < 220; i++) {
    step(g);
    step(restored);
    const stock = warehouseStatus(g, 2);
    assert.ok(stock.input + stock.inbound <= stock.capacity);
  }
  assert.deepEqual(restored, g);
  assert.ok(a.trips && b.trips);
  assert.ok(g.sites[2].delivered > 120);
});

test("production uses the output capacity and warehouse charges are atomic", () => {
  const g = newGame(1950);
  for (let i = 0; i < 1000; i++) step(g);
  assert.equal(g.sites[1].stock, 120);
  upgradeWarehouse(g, 1);
  upgradeWarehouse(g, 1);
  for (let i = 0; i < 1000; i++) step(g);
  assert.equal(g.sites[1].stock, 280);
  assert.equal(report(g)[0].assets, -660_000);
  const before = encode(g);
  assert.throws(() => upgradeWarehouse(g, 1), /до предела/);
  assert.throws(() => upgradeWarehouse(g, 0), /не найден/);
  assert.equal(encode(g), before);
  g.sites[1].warehouseLevel = 3;
  assert.throws(() => encode(g));
});
