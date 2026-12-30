import test from "node:test";
import assert from "node:assert/strict";
import {
  addVehicle,
  build,
  buildDepot,
  buy,
  newGame,
  sell,
  setSchedule,
  step,
  validate,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { depotCost, depotUsed, recall, release } from "../src/depots.js";
import { platformStatus } from "../src/platforms.js";
import { timetable } from "../src/schedule.js";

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

test("a depot is bought once, at a station with a railway", () => {
  const { g } = hub();
  const balance = g.balance;
  assert.throws(() => buildDepot(g, 4), /железную дорогу/);
  buildDepot(g, 0);
  assert.equal(g.balance, balance - depotCost);
  const saved = encode(g);
  assert.throws(() => buildDepot(g, 0), /уже построено/);
  assert.equal(encode(g), saved);
});

test("a parked train frees its platform and costs nothing until sent out", () => {
  const { g, a, b } = hub();
  assert.throws(() => recall(g, a.id), /нет депо/);
  buildDepot(g, 0);
  step(g);
  recall(g, a.id);
  assert.equal(a.depot, "parked");
  assert.equal(a.platform, undefined);
  assert.equal(depotUsed(g, 0), 1);
  run(g, 500, () => validate(g));
  assert.equal(a.trips, 0);
  assert.equal(a.profit, 0);
  assert.ok(b.trips > 0);
  const copy = decode(encode(g));
  release(g, a.id);
  release(copy, a.id);
  run(g, 500);
  run(copy, 500);
  assert.deepEqual(copy, g);
  assert.ok(a.trips > 0);
});

test("a train on the way finishes its trip before going in", () => {
  const { g, a } = hub();
  buildDepot(g, 0);
  run(g, 30);
  assert.ok(!a.wait && a.load);
  recall(g, a.id);
  assert.equal(a.depot, "recall");
  run(g, 1000, () => validate(g));
  assert.equal(a.depot, "parked");
  assert.equal(a.load, 0);
  assert.ok(a.trips > 0);
  release(g, a.id);
  assert.equal(a.depot, undefined);
});

test("a depot has four places", () => {
  const { g, a } = hub();
  buildDepot(g, 0);
  const fleet = [a];
  for (let i = 0; i < 4; i++) fleet.push(addVehicle(g, a.id));
  for (const line of fleet.slice(0, 4)) recall(g, line.id);
  assert.equal(depotUsed(g, 0), 4);
  assert.throws(() => recall(g, fleet[4].id), /нет свободных мест/);
  sell(g, fleet[0].id);
  recall(g, fleet[4].id);
  validate(decode(encode(g)));
});

test("trains held by the timetable leave the platform to another line", () => {
  const scenario = (depot) => {
    const { g, a, b } = hub();
    const fleet = [a, addVehicle(g, a.id), addVehicle(g, a.id)];
    setSchedule(g, a.id, 200);
    if (depot) buildDepot(g, 0);
    let stabled = 0;
    run(g, 6000, () => {
      validate(g);
      if (fleet.some((line) => line.depot === "stabled")) stabled++;
    });
    return { g, fleet, b, stabled };
  };
  const without = scenario(false);
  const withDepot = scenario(true);
  assert.equal(without.stabled, 0);
  assert.ok(withDepot.stabled > 0);
  assert.ok(withDepot.b.trips > without.b.trips);
  // Every scheduled train keeps getting its turn, to the very end.
  const before = withDepot.fleet.map((line) => line.trips);
  run(withDepot.g, 2000);
  withDepot.fleet.forEach((line, i) => assert.ok(line.trips > before[i]));
  const copy = decode(encode(withDepot.g));
  run(withDepot.g, 700);
  run(copy, 700);
  assert.deepEqual(copy, withDepot.g);
});

test("a train back from stabling keeps its place in the platform queue", () => {
  // One platform, two busy routes: whoever is held by the timetable steps
  // aside into the depot. Going to the back of the queue on the way out could
  // keep it off the platform for good on a crowded station.
  const { g, a, b } = hub();
  const fleet = [a, addVehicle(g, a.id), addVehicle(g, a.id)];
  const others = [b, addVehicle(g, b.id), addVehicle(g, b.id)];
  setSchedule(g, a.id, 100);
  buildDepot(g, 0);
  const place = new Map();
  let returns = 0,
    saved = false;
  run(g, 12000, () => {
    for (const line of fleet) {
      if (line.depot === "stabled" && !place.has(line)) {
        assert.ok(line.arrivedAt !== undefined);
        place.set(line, line.arrivedAt);
        if (!saved) {
          const copy = decode(encode(g));
          assert.equal(
            copy.lines.find((item) => item.id === line.id).arrivedAt,
            line.arrivedAt,
          );
          saved = true;
        }
      }
      if (line.depot === "due" && place.has(line)) {
        assert.equal(line.arrivedAt, place.get(line));
        place.delete(line);
        returns++;
      }
    }
  });
  validate(g);
  assert.ok(returns > 0);
  const before = [...fleet, ...others].map((line) => line.trips);
  run(g, 3000);
  [...fleet, ...others].forEach((line, i) =>
    assert.ok(line.trips > before[i], "train " + line.id + " stalled"),
  );
});

test("a parked train leaves the timetable", () => {
  const { g, a } = hub();
  const spare = addVehicle(g, a.id);
  setSchedule(g, a.id, "even");
  buildDepot(g, 0);
  recall(g, spare.id);
  const row = timetable(g).find((item) => item.line === a);
  assert.equal(row.count, 1);
  assert.equal(row.target, row.cycle);
  run(g, 2000, () => validate(g));
  assert.ok(a.trips > 1);
  assert.equal(platformStatus(g, 0).waiting, 0);
});

test("a damaged depot state is rejected", () => {
  const { g, a } = hub();
  a.depot = "parked";
  assert.throws(() => validate(g), /депо/);
});

test("time in the depot is not counted as a round trip", () => {
  const { g, a } = hub();
  buildDepot(g, 0);
  run(g, 600);
  recall(g, a.id);
  run(g, 3000);
  assert.equal(a.depot, "parked");
  release(g, a.id);
  validate(g);
  const parked = timetable(g).find((row) => row.line === a);
  assert.equal(parked.actualCycle, undefined);
  run(g, 600, () => assert.ok(a.cycle === undefined || a.cycle < 1000));
  assert.ok(a.cycle > 0);
});

test("a moving train cannot be saved as due out of the depot", () => {
  const { g, a } = hub();
  buildDepot(g, 0);
  run(g, 30);
  assert.equal(a.wait, 0);
  a.depot = "due";
  assert.throws(() => validate(g), /депо/);
});
