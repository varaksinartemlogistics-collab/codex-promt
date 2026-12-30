import test from "node:test";
import assert from "node:assert/strict";
import {
  addPlatform,
  build,
  buy,
  newGame,
  setLoadingLimit,
  step,
  validate,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { platformCost, platformStatus } from "../src/platforms.js";
import { terminalStatus } from "../src/terminals.js";

function hub() {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  build(g, 0, 6, "rail");
  const a = buy(g, 0, 3, "rail");
  const b = buy(g, 0, 6, "rail");
  return { g, a, b };
}
const run = (g, ticks, each) => {
  for (let i = 0; i < ticks; i++) {
    step(g);
    each?.();
  }
};

test("one platform takes one train at a time, the next waits outside", () => {
  const { g, a, b } = hub();
  step(g);
  assert.equal(a.platform, 1);
  assert.equal(b.platform, undefined);
  assert.equal(b.wait, 10);
  assert.deepEqual(platformStatus(g, 0), { total: 1, busy: 1, waiting: 1 });
  const copy = decode(encode(g));
  run(g, 200);
  run(copy, 200);
  assert.deepEqual(copy, g);
  assert.ok(a.trips > 0 && b.trips > 0);
});

test("a second platform lets two trains stand and halves the departure gap", () => {
  const { g, a, b } = hub();
  const balance = g.balance;
  addPlatform(g, 0);
  assert.equal(g.balance, balance - platformCost);
  assert.equal(terminalStatus(g, 0, "rail").interval, 9);
  step(g);
  assert.deepEqual([a.platform, b.platform], [1, 2]);
  run(g, 18);
  assert.ok(a.load && b.load);
  validate(decode(encode(g)));
});

test("platform purchases are atomic and capped", () => {
  const { g } = hub();
  for (let i = 0; i < 3; i++) addPlatform(g, 0);
  const saved = encode(g);
  assert.throws(() => addPlatform(g, 0), /не помещается/);
  assert.throws(() => addPlatform(g, 4), /железную дорогу/);
  assert.equal(encode(g), saved);
});

test("two trains cannot be saved on one platform", () => {
  const { g, b } = hub();
  step(g);
  b.platform = 1;
  assert.throws(() => validate(g), /платформ/);
});

test("a save made before platforms keeps running", () => {
  const { g, a, b } = hub();
  run(g, 14);
  for (const line of g.lines) {
    delete line.platform;
    delete line.arrivedAt;
  }
  const old = decode(encode(g));
  run(old, 400, () => validate(old));
  assert.ok(old.lines.every((line) => line.trips > a.trips + b.trips));
});

test("a train with nothing to load gives its platform to the feeder", () => {
  const g = newGame(1950);
  build(g, 1, 0, "rail");
  build(g, 0, 2, "rail");
  const via = { origin: 1, dest: 2 };
  const feeder = buy(g, 1, 0, "rail", via);
  // The feeder leaves loaded; the onward train then holds the only platform of
  // the hub while it has nothing to take.
  run(g, 10);
  const onward = buy(g, 0, 2, "rail", via);
  setLoadingLimit(g, onward.id, 100);
  run(g, 3000, () => validate(g));
  assert.ok(feeder.trips > 1 && onward.trips > 1);
});
