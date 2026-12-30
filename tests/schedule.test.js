import test from "node:test";
import assert from "node:assert/strict";
import {
  addVehicle,
  build,
  buy,
  newGame,
  setSchedule,
  setTitle,
  step,
  validate,
} from "../src/sim.js";
import { held, roundTrip, timetable } from "../src/schedule.js";
import { decode, encode } from "../src/storage.js";

// Trucks from the quarry to the brick works, never short of stone.
function trucks(count, interval) {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  const first = buy(g, 1, 2, "road");
  if (interval) setSchedule(g, first.id, interval);
  for (let i = 1; i < count; i++) addVehicle(g, first.id);
  return g;
}

// Runs the game and lists departures from the loading terminal as [tick, id].
function departures(g, ticks, key = "departed") {
  const list = [];
  const seen = new Map(g.lines.map((l) => [l.id, l[key]]));
  for (let i = 0; i < ticks; i++) {
    g.sites[1].stock = 100;
    g.sites[2].input = 0;
    step(g);
    for (const l of g.lines)
      if (l[key] !== seen.get(l.id)) {
        seen.set(l.id, l[key]);
        list.push([l[key], l.id]);
      }
  }
  return list;
}

const gaps = (list) => list.slice(1).map(([tick], i) => tick - list[i][0]);

test("without a timetable vehicles leave as fast as the terminal lets them", () => {
  const g = trucks(2);
  const [gap] = gaps(departures(g, 40));
  assert.equal(gap, 22);
  assert.ok(g.lines.every((l) => l.interval === undefined));
});

test("a fixed interval spaces departures and every vehicle keeps its turn", () => {
  // Longer than the whole round trip, so all three stand ready at the terminal.
  const g = trucks(3, 200);
  assert.ok(roundTrip(g.lines[0]) < 200);
  const list = departures(g, 1900);
  assert.ok(gaps(list).every((gap) => gap === 200));
  assert.deepEqual(
    list.slice(0, 9).map(([, id]) => id),
    [1, 2, 3, 1, 2, 3, 1, 2, 3],
  );
  const [row] = timetable(g);
  assert.equal(row.headway, 200);
  assert.equal(row.actualCycle, 600);
  assert.equal(row.needed, 1);
  assert.equal(row.capacity, 4);
  validate(g);
});

test("an even timetable spreads a bunched fleet over the round trip", () => {
  const bunched = departures(trucks(3), 3000);
  assert.ok(Math.min(...gaps(bunched)) < 30);
  const g = trucks(3, "even");
  const target = Math.floor(roundTrip(g.lines[0]) / 3);
  const spaced = gaps(departures(g, 3000));
  assert.ok(spaced.every((gap) => gap >= target));
  // Spacing must not feed on its own waits and drift apart.
  assert.ok(spaced.slice(-9).every((gap) => gap <= target + 3));
  assert.equal(timetable(g)[0].target, target);
});

test("the timetable belongs to the route and survives a saved game", () => {
  const g = trucks(2);
  const other = buy(g, 0, 3, "road");
  setSchedule(g, g.lines[0].id, 50);
  assert.deepEqual(
    g.lines.map((l) => l.interval),
    [50, 50, undefined],
  );
  assert.equal(addVehicle(g, g.lines[0].id).interval, 50);
  assert.equal(buy(g, 1, 2, "road").interval, 50);
  assert.equal(other.interval, undefined);
  assert.throws(() => setSchedule(g, g.lines[0].id, 30), /интервал/);
  assert.throws(() => setSchedule(g, 999, 50), /Линия/);
  for (let i = 0; i < 137; i++) step(g);
  assert.ok(g.lines.some((l) => l.wait === 1 && held(g, l)));
  const copy = decode(encode(g));
  for (let i = 0; i < 700; i++) {
    step(g);
    step(copy);
  }
  assert.deepEqual(copy, g);
  setSchedule(g, g.lines[0].id, 0);
  assert.ok(g.lines.every((l) => l.interval === undefined));
  g.lines[0].interval = 7;
  assert.throws(() => validate(g));
  g.lines[0].interval = 50;
  g.lines[0].departed = g.tick + 1;
  assert.throws(() => validate(g));
});

test("passengers are spaced at both ends", () => {
  const g = newGame(1950);
  const first = buy(g, 0, 3, "road");
  setSchedule(g, first.id, 100);
  addVehicle(g, first.id);
  const out = [],
    back = [];
  for (let i = 0; i < 2000; i++) {
    step(g);
    for (const l of g.lines) {
      if (l.departed === g.tick) out.push([g.tick]);
      if (l.departedBack === g.tick) back.push([g.tick]);
    }
  }
  for (const list of [out, back]) {
    assert.ok(list.length > 10);
    assert.ok(gaps(list).every((gap) => gap >= 100));
  }
  validate(g);
});

test("trains held by the timetable keep no track from other services", () => {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  build(g, 3, 6, "rail");
  const through = buy(g, 0, 6, "rail");
  setSchedule(g, through.id, 200);
  addVehicle(g, through.id);
  const local = buy(g, 6, 3, "rail");
  const trips = () => g.lines.map((l) => l.trips);
  for (let i = 0; i < 4000; i++) {
    step(g);
    for (const l of g.lines)
      if (l.wait && l.queuedAt != null) assert.ok(!held(g, l));
  }
  assert.ok(
    trips().every((n) => n >= 8),
    trips().join(),
  );
  validate(g);
});

test("a line title is shared by the route, saved and validated", () => {
  const g = trucks(2);
  const [first] = g.lines;
  setTitle(g, first.id, "  Камень  ");
  addVehicle(g, first.id);
  assert.deepEqual(
    g.lines.map((l) => l.title),
    ["Камень", "Камень", "Камень"],
  );
  assert.equal(decode(encode(g)).lines[0].title, "Камень");
  g.lines[0].title = "x".repeat(41);
  assert.throws(() => validate(g));
  setTitle(g, first.id, " ");
  assert.ok(g.lines.every((l) => l.title === undefined));
});
