import test from "node:test";
import assert from "node:assert/strict";
import { holdRoad } from "../src/headway.js";
import { itinerary, length } from "../src/alignment.js";
import { center } from "../src/crossings.js";

function setup() {
  const sites = [
    [0, 0],
    [20, 0],
    [50, 0],
    [20, 20],
  ].map(([x, z]) => ({ x, z }));
  const links = [
    [0, 1, 0.2],
    [1, 2, 0],
    [1, 3, 0],
  ].map(([a, b, bend]) => ({ a, b, bend, mode: "road" }));
  return { sites, links, lines: [] };
}

function add(game, path, returning = false) {
  const line = {
    id: game.lines.length + 1,
    mode: "road",
    path,
    returning,
    length: length(itinerary(game, path, "road")),
    distance: 0,
    wait: 0,
  };
  if (returning) line.distance = line.length;
  game.lines.push(line);
  return line;
}

// Position a vehicle by rendered centre along its current direction of travel.
function place(line, distance) {
  const offset = center(line, 0);
  const position = (distance - offset) / (1 - (2 * offset) / line.length);
  line.distance = line.returning ? line.length - position : position;
}

test("dispatch leaves four units and always yields to moving vehicles, independent of id", () => {
  const g = setup();
  const next = add(g, [0, 1]);
  const active = add(g, [0, 1]);
  const saved = structuredClone(g);
  assert.ok(holdRoad(g, next, 0, true));
  assert.deepEqual(g, saved);
  place(active, 4.7);
  assert.ok(holdRoad(g, next, 0, true));
  place(active, 4.9);
  assert.equal(holdRoad(g, next, 0, true), false);
  active.distance = 0;
  active.wait = 1;
  assert.equal(holdRoad(g, next, 0, true), false);
  active.wait = 0;
  active.mode = "rail";
  assert.equal(holdRoad(g, next, 0, true), false);
  assert.equal(holdRoad(g, active, 0, true), false);
});

test("old overlapping vehicles separate by id both ways, opposite lanes stay open", () => {
  for (const returning of [false, true]) {
    const g = setup();
    const first = add(g, [1, 2], returning),
      later = add(g, [1, 2], returning);
    place(first, 8);
    place(later, 8);
    const delta = returning ? -0.35 : 0.35;
    assert.equal(holdRoad(g, first, first.distance + delta), false);
    assert.ok(holdRoad(g, later, later.distance + delta));
    first.returning = !returning;
    assert.equal(holdRoad(g, later, later.distance + delta), false);
    assert.equal(holdRoad(g, later, later.distance, true), false);
  }
});

test("multi-hop vehicle behind a stopped truck on an independently reversed route uses arc length", () => {
  const g = setup();
  const truck = add(g, [2, 1], true);
  const bus = add(g, [0, 1, 2]);
  const arc = length(itinerary(g, [0, 1], "road"));
  place(truck, 8);
  place(bus, arc + 5.25);
  assert.equal(holdRoad(g, bus, bus.distance + 0.35), false);
  place(bus, arc + 5.4);
  assert.ok(holdRoad(g, bus, bus.distance + 0.35));
  assert.equal(holdRoad(g, truck, truck.distance - 0.35), false);
});

test("following distance extends over an intermediate station in both directions", () => {
  for (const returning of [false, true]) {
    const g = setup();
    const bus = add(g, [0, 1, 2], returning);
    const truck = add(g, [0, 1, 2], returning);
    const distance = length(itinerary(g, returning ? [2, 1] : [0, 1], "road"));
    const delta = returning ? -0.35 : 0.35;
    place(bus, distance - 1.6);
    place(truck, distance + 1);
    assert.ok(holdRoad(g, bus, bus.distance + delta));
    assert.equal(holdRoad(g, truck, truck.distance + delta), false);
    place(truck, distance + 1.5);
    assert.equal(holdRoad(g, bus, bus.distance + delta), false);
  }
});

test("merging traffic yields to the nearer approach and a new departure waits for arrivals", () => {
  const g = setup();
  const truck = add(g, [0, 1, 2]);
  const bus = add(g, [3, 1, 2]);
  const start = add(g, [1, 2]);
  start.wait = 1;
  place(truck, truck.length - 30 - 2.5);
  place(bus, 20 - 2.5);
  assert.equal(holdRoad(g, truck, truck.distance + 0.35), false);
  assert.ok(holdRoad(g, bus, bus.distance + 0.35));
  place(bus, 20 - 1.8);
  assert.equal(holdRoad(g, bus, bus.distance + 0.35), false);
  assert.ok(holdRoad(g, truck, truck.distance + 0.35));
  assert.ok(holdRoad(g, start, 0, true));
});

test("oncoming vehicles through a node keep their lanes and never wait for each other", () => {
  const g = setup();
  const east = add(g, [0, 1, 2]);
  const west = add(g, [2, 1, 0]);
  const toNode = length(itinerary(g, [0, 1], "road"));
  for (const gap of [0.5, 1.2, 2]) {
    place(east, toNode - gap);
    place(west, 30 - gap);
    assert.equal(holdRoad(g, east, east.distance + 0.35), false);
    assert.equal(holdRoad(g, west, west.distance + 0.35), false);
  }
});
