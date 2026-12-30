import test from "node:test";
import assert from "node:assert/strict";
import {
  addVehicle,
  build,
  buy,
  newGame,
  setLoadingLimit,
  step,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

function quarry(stock) {
  const g = newGame(1950);
  build(g, 1, 2, "rail");
  const line = buy(g, 1, 2, "rail");
  g.sites[1].stock = stock;
  setLoadingLimit(g, line.id, 25);
  return { g, line };
}

test("a partial train waits without reserving track or cargo, then departs at its limit", () => {
  const { g, line } = quarry(1);
  const oldBalance = g.balance;
  for (let i = 0; i < 10; i++) step(g);
  assert.equal(line.loadingSince, 10);
  assert.equal(line.queuedAt, undefined);
  assert.equal(line.load, 0);
  assert.equal(g.sites[1].stock, 3);
  assert.equal(g.balance, oldBalance);
  const restored = decode(encode(g));
  for (let i = 0; i < 25; i++) {
    step(g);
    step(restored);
  }
  assert.deepEqual(restored, g);
  assert.equal(line.wait, 0);
  assert.equal(line.load, 8);
  assert.equal(line.loadingSince, undefined);
  assert.ok(g.balance < oldBalance);
});

test("full load departs early and cloning preserves the chosen itinerary and setting", () => {
  const { g, line } = quarry(21);
  const second = addVehicle(g, line.id);
  assert.deepEqual(second.path, line.path);
  assert.notEqual(second.path, line.path);
  assert.equal(second.loadingLimit, 25);
  for (let i = 0; i < 14; i++) step(g);
  assert.ok(line.wait && !line.load);
  step(g);
  assert.equal(line.load, line.capacity);
  assert.equal(second.load, 0);
  setLoadingLimit(g, second.id, 0);
  assert.equal(second.loadingSince, undefined);
  assert.throws(() => setLoadingLimit(g, second.id, 26));
});

test("waiting for passengers does not prevent another line from taking its train slot", () => {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  const first = buy(g, 0, 3, "rail");
  const other = buy(g, 3, 0, "rail");
  setLoadingLimit(g, first.id, 100);
  for (let i = 0; i < 10; i++) step(g);
  assert.equal(first.loadingSince, 10);
  assert.equal(first.queuedAt, undefined);
  assert.equal(first.load, 0);
  assert.ok(other.load > 0);
});
