import test from "node:test";
import assert from "node:assert/strict";
import {
  addPlatform,
  addVehicle,
  build,
  buy,
  newGame,
  sell,
  setLoadingLimit,
  setPlatform,
  step,
  validate,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { platformCost, platformStatus } from "../src/platforms.js";
import { terminalStatus } from "../src/terminals.js";
import { timetable } from "../src/schedule.js";
import { lineVehicle } from "../src/content.js";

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

test("a route waits for its own platform while another one is free", () => {
  const { g, a, b } = hub();
  addPlatform(g, 0);
  setPlatform(g, a.id, 0, 2);
  setPlatform(g, b.id, 0, 2);
  step(g);
  assert.deepEqual([a.platform, b.platform], [2, undefined]);
  assert.deepEqual(platformStatus(g, 0), { total: 2, busy: 1, waiting: 1 });
  const copy = decode(encode(g));
  let stood = 0;
  const watch = () => {
    for (const line of g.lines)
      if (!line.returning && line.platform) {
        assert.equal(line.platform, 2);
        stood++;
      }
    validate(g);
  };
  run(g, 3000, watch);
  run(copy, 3000);
  assert.deepEqual(copy, g);
  assert.ok(stood && a.trips > 1 && b.trips > 1);
});

test("a train waiting for a busy platform lets the next one use a free one", () => {
  const { g, a, b } = hub();
  const second = addVehicle(g, a.id);
  addPlatform(g, 0);
  setPlatform(g, a.id, 0, 1);
  a.arrivedAt = 0;
  second.arrivedAt = 0;
  step(g);
  assert.deepEqual(
    [a.platform, b.platform, second.platform],
    [1, 2, undefined],
  );
});

test("an unassigned train leaves the assigned platform free if it can", () => {
  const { g, a, b } = hub();
  addPlatform(g, 0);
  setPlatform(g, b.id, 0, 1);
  step(g);
  assert.deepEqual([a.platform, b.platform], [2, 1]);
});

test("an earlier unassigned train keeps one platform for itself", () => {
  const { g, a, b } = hub();
  addPlatform(g, 0);
  setPlatform(g, b.id, 0, 1);
  a.arrivedAt = 0;
  b.arrivedAt = 0;
  step(g);
  assert.deepEqual([a.platform, b.platform], [2, 1]);
});

test("an assignment belongs to the route and can be cleared", () => {
  const { g, a, b } = hub();
  addPlatform(g, 0);
  addPlatform(g, 3);
  setPlatform(g, a.id, 0, 2);
  setPlatform(g, a.id, 3, 1);
  const second = addVehicle(g, a.id);
  assert.deepEqual(second.berths, { 0: 2, 3: 1 });
  assert.notEqual(second.berths, a.berths);
  assert.equal(b.berths, undefined);
  setPlatform(g, second.id, 0, 0);
  assert.deepEqual([a.berths, second.berths], [{ 3: 1 }, { 3: 1 }]);
  setPlatform(g, a.id, 3, 0);
  assert.ok(!("berths" in a) && !("berths" in second));
});

test("an assigned platform caps what the schedule panel promises", () => {
  const { g, a } = hub();
  addPlatform(g, 0);
  // A fleet large enough for the terminal to be the limit.
  for (let id = 100; id < 130; id++) g.lines.push({ ...a, id });
  const [free] = timetable(g);
  for (const line of g.lines.filter((line) => line.b === a.b))
    line.berths = { 0: 1 };
  const [bound] = timetable(g);
  assert.ok(bound.capacity < free.capacity);
});

test("a platform that does not exist is refused and never loaded", () => {
  const { g, a } = hub();
  const saved = encode(g);
  assert.throws(() => setPlatform(g, a.id, 0, 2), /платформы нет/);
  assert.throws(() => setPlatform(g, a.id, 6, 1), /не ходит/);
  assert.equal(encode(g), saved);
  for (const berths of [{ 0: 2 }, { 6: 1 }, {}, [1], null]) {
    a.berths = berths;
    assert.throws(() => validate(g), /платформ/);
  }
});

test("sale on arrival releases the platform assignment within the same step", () => {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  build(g, 0, 6, "rail");
  addPlatform(g, 0);
  const a = buy(g, 3, 0, "rail");
  setPlatform(g, a.id, 0, 1);
  run(g, 10);
  assert.ok(a.load);
  sell(g, a.id);
  run(g, Math.ceil(a.length / lineVehicle(a).speed) - 1);
  const b = buy(g, 0, 6, "rail");
  step(g);
  assert.equal(g.lines.includes(a), false);
  assert.equal(b.platform, 1);
  validate(g);
});
