import test from "node:test";
import assert from "node:assert/strict";
import { crossings, blocked, closed, center } from "../src/crossings.js";
import { itinerary, length } from "../src/alignment.js";

function junction() {
  const sites = [
    [-20, 0],
    [20, 0],
    [0, -20],
    [0, 20],
    [30, 0],
    [0, 30],
  ].map(([x, z]) => ({ x, z }));
  const links = [
    { mode: "road", a: 0, b: 1 },
    { mode: "rail", a: 2, b: 3 },
  ];
  return { sites, links, lines: [] };
}

function vehicle(g, mode, path) {
  const line = {
    mode,
    path,
    length: length(itinerary(g, path, mode)),
    returning: false,
    wait: 0,
    distance: 0,
  };
  g.lines.push(line);
  return line;
}

// Convert a desired world-space centre to the simulator's endpoint distance.
function progress(line, physical) {
  const inset = center(line, 0);
  return ((physical - inset) * line.length) / (line.length - 2 * inset);
}

test("curved link intersects at a sampled vertex once; no crossing at a station or parallel link", () => {
  const g = junction();
  g.links[0].bend = 0.2;
  const [hit] = crossings(g);
  assert.equal(crossings(g).length, 1);
  assert.deepEqual([hit.x, hit.z], [0, 8]);
  assert.equal(hit.road, g.links[0]);
  assert.equal(hit.rail, g.links[1]);
  g.links.push({ mode: "rail", a: 0, b: 4 });
  assert.equal(crossings(g).length, 1);
  const flat = junction();
  flat.sites[0].x = -6;
  assert.deepEqual(crossings(flat), []);
  const parallel = junction();
  parallel.links[1] = { mode: "rail", a: 0, b: 4 };
  assert.deepEqual(crossings(parallel), []);
});

test("signals follow the active train nose and tail, ignoring platform queues", () => {
  const g = junction();
  const [hit] = crossings(g);
  const train = vehicle(g, "rail", [2, 3]);
  assert.equal(closed(g, hit), false);
  for (const returning of [false, true]) {
    train.returning = returning;
    const direction = returning ? -1 : 1;
    for (const [offset, expected] of [
      [-14, false],
      [-10, true],
      [0, true],
      [4, true],
      [6, false],
    ]) {
      train.distance = progress(train, 20 + direction * offset);
      assert.equal(closed(g, hit), expected);
    }
  }
  train.distance = 20;
  train.queuedAt = 0;
  assert.equal(closed(g, hit), false);
  delete train.queuedAt;
  train.wait = 1;
  assert.equal(closed(g, hit), false);
});

test("stop before either approach, allow a committed truck to clear, release without a train", () => {
  const g = junction();
  const bus = vehicle(g, "road", [0, 1]);
  const train = vehicle(g, "rail", [2, 3]);
  train.distance = 20;
  assert.equal(blocked(g, train, 25), false);
  for (const returning of [false, true]) {
    bus.returning = returning;
    const sign = returning ? -1 : 1;
    bus.distance = progress(bus, 20 - sign * 2.35);
    assert.equal(blocked(g, bus, bus.distance + sign * 0.35), true);
    assert.equal(blocked(g, bus, bus.distance + sign * 10), true);
    bus.distance = progress(bus, 20 - sign);
    assert.equal(blocked(g, bus, bus.distance + sign * 0.35), false);
  }
  g.lines.pop();
  bus.distance = 40;
  assert.equal(blocked(g, bus, 0), false);
});

test("reversed legs after an intermediate station use curve arc length and survive reconstruction", () => {
  const g = junction();
  g.links[0].bend = 0.2;
  g.links.push({ mode: "road", a: 1, b: 4 }, { mode: "rail", a: 3, b: 5 });
  const train = vehicle(g, "rail", [5, 3, 2]);
  const truck = vehicle(g, "road", [4, 1, 0]);
  train.distance = progress(train, 22);
  truck.distance = progress(truck, 10 + (truck.length - 10) / 2 - 2.3);
  for (const state of [g, structuredClone(g)]) {
    assert.equal(blocked(state, state.lines[1], truck.distance + 0.35), true);
    state.lines[0].distance = progress(train, 29);
    assert.equal(blocked(state, state.lines[1], truck.distance + 0.35), false);
  }
});

test("adding a crossing updates existing routes without invalidating old signal references", () => {
  const g = junction();
  const rail = g.links.pop();
  const truck = vehicle(g, "road", [0, 1]);
  assert.equal(blocked(g, truck, 40), false);
  g.links.push(rail);
  const train = vehicle(g, "rail", [2, 3]);
  train.distance = 20;
  assert.equal(blocked(g, truck, 40), true);
  const [hit] = crossings(g);
  g.links.push({ mode: "rail", a: 3, b: 5 });
  assert.equal(closed(g, hit), true);
});
