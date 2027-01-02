import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  demolish,
  insertJunction,
  newGame,
  setSignalGreen,
  step,
  validate,
} from "../src/sim.js";
import { addJunction, removeJunction } from "../src/junctions.js";
import {
  approachSince,
  approachStart,
  clearanceTicks,
  cycleTicks,
  greenApproach,
  roadSignals,
  signalBlocked,
  signalGreen,
  stopMargin,
} from "../src/road-signals.js";
import { center, distanceAt } from "../src/crossings.js";
import { itinerary, length } from "../src/alignment.js";
import { encode, decode } from "../src/storage.js";

// A road node with four approaches: 9 is the node cut into Берёзов —
// Северск, plus two branches, to Северск (3) and Заречье (2).
function junction() {
  const g = newGame(1950);
  insertJunction(g, g.links[1], 0.5);
  const node = g.sites.length - 1;
  build(g, node, 3, "road");
  build(g, node, 2, "road");
  return { g, node };
}

// The neighbour at the other end of each approach, in cycle order.
function neighbours(g, signal, node) {
  return signal.approaches.map((a) =>
    a.link.a === node ? a.link.b : a.link.a,
  );
}

// Runs of one cycle from tick 0: which approach (index or -1) is green for
// how many ticks.
function phases(g, signal) {
  const runs = [];
  const cycle = cycleTicks(g, signal);
  const tick = g.tick;
  for (let t = 0; t < cycle; t++) {
    g.tick = t;
    const open = greenApproach(g, signal);
    const index = open ? signal.approaches.indexOf(open) : -1;
    if (runs.at(-1)?.index === index) runs.at(-1).ticks++;
    else runs.push({ index, ticks: 1 });
  }
  g.tick = tick;
  return runs;
}

test("each approach can keep its own green; the rest follow the node", () => {
  const { g, node } = junction();
  const signal = roadSignals(g).find((s) => s.site === node);
  const ids = neighbours(g, signal, node);
  assert.equal(signal.approaches.length, 4);
  assert.equal(cycleTicks(g, signal), 4 * (60 + clearanceTicks));
  // A shorter green on the first approach only shortens its phase.
  setSignalGreen(g, node, 30, ids[0]);
  assert.deepEqual(g.sites[node].greens, { [ids[0]]: 30 });
  assert.deepEqual(phases(g, signal), [
    { index: 0, ticks: 30 },
    { index: -1, ticks: clearanceTicks },
    { index: 1, ticks: 60 },
    { index: -1, ticks: clearanceTicks },
    { index: 2, ticks: 60 },
    { index: -1, ticks: clearanceTicks },
    { index: 3, ticks: 60 },
    { index: -1, ticks: clearanceTicks },
  ]);
  assert.equal(cycleTicks(g, signal), 30 + 60 * 3 + 4 * clearanceTicks);
  // The node-wide green is the base for the others.
  setSignalGreen(g, node, 90);
  assert.equal(signalGreen(g, signal, signal.approaches[0]), 30);
  assert.equal(signalGreen(g, signal, signal.approaches[1]), 90);
  assert.equal(cycleTicks(g, signal), 30 + 90 * 3 + 4 * clearanceTicks);
  // Another approach gets its own longer green.
  setSignalGreen(g, node, 120, ids[2]);
  assert.equal(signalGreen(g, signal, signal.approaches[2]), 120);
  assert.equal(signalGreen(g, signal, signal.approaches[1]), 90);
  assert.equal(signalGreen(g, signal), 90, "the node-wide value stays");
  const runs = phases(g, signal);
  assert.deepEqual(
    runs.map(({ index, ticks }) => [index, ticks]),
    [
      [0, 30],
      [-1, clearanceTicks],
      [1, 90],
      [-1, clearanceTicks],
      [2, 120],
      [-1, clearanceTicks],
      [3, 90],
      [-1, clearanceTicks],
    ],
  );
});

test("an own green equal to the base is not stored and leaves no trace", () => {
  const { g, node } = junction();
  const ids = neighbours(
    g,
    roadSignals(g).find((s) => s.site === node),
    node,
  );
  setSignalGreen(g, node, 90);
  setSignalGreen(g, node, 90, ids[1]);
  assert.equal("greens" in g.sites[node], false);
  setSignalGreen(g, node, 30, ids[1]);
  assert.deepEqual(g.sites[node].greens, { [ids[1]]: 30 });
  // Going back to the base removes the entry and then the field.
  setSignalGreen(g, node, 90, ids[1]);
  assert.equal("greens" in g.sites[node], false);
  // With the default node-wide green, 60 is the base.
  const plain = junction();
  setSignalGreen(plain.g, plain.node, 60, ids[1]);
  assert.equal("greens" in plain.g.sites[plain.node], false);
});

test("phases and the yield window follow each approach's own green", () => {
  const { g, node } = junction();
  const signal = roadSignals(g).find((s) => s.site === node);
  const ids = neighbours(g, signal, node);
  setSignalGreen(g, node, 120, ids[1]);
  const second = signal.approaches[1];
  const start = approachStart(g, signal, second);
  assert.equal(start, 60 + clearanceTicks);
  g.tick = start;
  assert.equal(greenApproach(g, signal), second);
  assert.equal(approachSince(g, signal, second), 0);
  g.tick = start + 59;
  assert.equal(approachSince(g, signal, second), 59);
  g.tick = start + 60;
  assert.equal(approachSince(g, signal, second), 60);
  // The wrap-around keeps the phase of the first approach right.
  g.tick = cycleTicks(g, signal) + 5;
  assert.equal(greenApproach(g, signal), signal.approaches[0]);
  assert.equal(approachSince(g, signal, signal.approaches[0]), 5);
});

// A junction with four road links and nothing else, as in the signal tests.
function crossing() {
  const g = {
    tick: 0,
    sites: [
      [-50, 0],
      [50, 0],
      [0, -50],
      [0, 50],
    ].map(([x, z]) => ({ x, z })),
    links: [],
    lines: [],
  };
  g.sites.push({ x: 0, z: 0, type: "junction", mode: "road" });
  g.links = [0, 1, 2, 3].map((a) => ({ mode: "road", a, b: 4 }));
  const add = (path) => {
    const line = {
      id: g.lines.length + 1,
      mode: "road",
      path,
      returning: false,
      wait: 0,
      length: length(itinerary(g, path, "road")),
      distance: 0,
    };
    g.lines.push(line);
    return line;
  };
  const place = (line, at) => {
    line.distance = distanceAt(line, at);
  };
  return { g, add, place };
}

test("a vehicle yields to a stuck one only during the first half of its own green", () => {
  for (const [own, green] of [
    [undefined, 60],
    [120, 120],
    [30, 30],
  ]) {
    const { g, add, place } = crossing();
    if (own !== undefined) g.sites[4].greens = { 2: own };
    const signal = roadSignals(g)[0];
    const approach = signal.approaches.find(
      (a) => a.link.a === 2 || a.link.b === 2,
    );
    const stuck = add([0, 4, 1]),
      waiting = add([2, 4, 3]);
    place(stuck, 50);
    place(waiting, 50 - stopMargin - 0.1);
    const next = waiting.distance + 0.35;
    const start = approachStart(g, signal, approach);
    // Half of this approach's green, not of the default one.
    g.tick = start;
    assert.equal(signalBlocked(g, waiting, next), true, own + " start");
    g.tick = start + green / 2 - 1;
    assert.equal(signalBlocked(g, waiting, next), true, own + " yielding");
    g.tick = start + green / 2;
    assert.equal(signalBlocked(g, waiting, next), false, own + " released");
    g.tick = start + green;
    assert.equal(signalBlocked(g, waiting, next), true, own + " clearance");
  }
});

test("own greens are saved, loaded and checked on loading", () => {
  const { g, node } = junction();
  const signal = roadSignals(g).find((s) => s.site === node);
  const ids = neighbours(g, signal, node);
  setSignalGreen(g, node, 30, ids[0]);
  setSignalGreen(g, node, 120, ids[1]);
  setSignalGreen(g, node, 90);
  setSignalGreen(g, node, 60, ids[2]);
  const copy = decode(encode(g));
  assert.deepEqual(copy.sites[node].greens, g.sites[node].greens);
  assert.equal(copy.sites[node].greens[ids[2]], 60);
  assert.equal(copy.sites[node].green, 90);
  for (let i = 0; i < 1000; i++) {
    step(g);
    step(copy);
  }
  assert.deepEqual(copy, g);
  const forged = (mutate) => {
    const bad = structuredClone(copy);
    mutate(bad.sites[node]);
    assert.throws(() => validate(bad));
  };
  for (const bad of [
    { [ids[0]]: 45 },
    { [ids[0]]: "90" },
    { [ids[0]]: null },
    { [ids[0]]: true },
    {},
    [],
    90,
    "30",
  ])
    forged((s) => (s.greens = bad));
  for (const key of ["99", "abc", "-1", "1.5", "5"])
    forged((s) => (s.greens = { [key]: 30 }));
  // A railway junction never has signal timing.
  const rail = newGame(1950);
  const link = rail.links.find((l) => l.mode === "rail");
  insertJunction(rail, link, 0.5);
  const railNode = rail.sites.length - 1;
  const badRail = structuredClone(rail);
  badRail.sites[railNode].greens = { 0: 30 };
  assert.throws(() => validate(badRail));
  const badGreen = structuredClone(rail);
  badGreen.sites[railNode].green = 90;
  assert.throws(() => validate(badGreen));
});

test("a timing is refused where there is no approach or no road signal", () => {
  const { g, node } = junction();
  const refused = (act, message) => {
    const before = structuredClone(g);
    assert.throws(act, message);
    assert.deepEqual(g, before);
  };
  refused(() => setSignalGreen(g, node, 90, 5), /Нет такого подхода/);
  refused(() => setSignalGreen(g, node, 90, 7), /Нет такого подхода/);
  refused(() => setSignalGreen(g, node, 90, String(3)), /Нет такого подхода/);
  refused(() => setSignalGreen(g, node, 45, 3), /длительности нет/);
  refused(() => setSignalGreen(g, node, 90, 3.5), /Нет такого подхода/);
  const plain = newGame(1950);
  insertJunction(plain, plain.links[1], 0.5);
  assert.throws(() => setSignalGreen(plain, 9, 90, 3), /нет светофора/);
  assert.equal("greens" in plain.sites[9], false);
});

test("traffic keeps moving with own greens", () => {
  const { g, node } = junction();
  const signal = roadSignals(g).find((s) => s.site === node);
  const ids = neighbours(g, signal, node);
  setSignalGreen(g, node, 30, ids[0]);
  setSignalGreen(g, node, 120, ids[1]);
  buy(g, 0, 6, "road");
  buy(g, 6, 3, "road");
  buy(g, 3, 0, "road");
  for (let i = 0; i < 4000; i++) step(g);
  validate(structuredClone(g));
  assert.ok(
    g.lines.every((line) => line.trips > 2),
    "a line got stuck",
  );
  // No two vehicles on the same road share a spot closer than the margin.
  const onRoad = g.lines.filter((line) => !line.wait);
  for (let i = 0; i < onRoad.length; i++)
    for (let j = i + 1; j < onRoad.length; j++) {
      const a = onRoad[i],
        b = onRoad[j];
      if (a.returning !== b.returning || a.path[0] !== b.path[0]) continue;
      assert.ok(Math.abs(center(a) - center(b)) >= 2.4 - 1e-7);
    }
});

test("a cut road moves the own green to the new node; a removed link drops it", () => {
  const { g, node } = junction();
  setSignalGreen(g, node, 120, 2);
  const link = g.links.find(
    (l) =>
      l.mode === "road" &&
      ((l.a === node && l.b === 2) || (l.a === 2 && l.b === node)),
  );
  insertJunction(g, link, 0.5);
  const cut = g.sites.length - 1;
  assert.deepEqual(g.sites[node].greens, { [cut]: 120 });
  const signal = roadSignals(g).find((s) => s.site === node);
  const approach = signal.approaches.find(
    (a) => (a.link.a === node ? a.link.b : a.link.a) === cut,
  );
  assert.equal(signalGreen(g, signal, approach), 120);
  validate(structuredClone(g));
  // Removing the branch to the city drops its own green and the field.
  const branch = g.links.find(
    (l) =>
      l.mode === "road" &&
      ((l.a === node && l.b === 3) || (l.a === 3 && l.b === node)),
  );
  setSignalGreen(g, node, 90, 3);
  demolish(g, branch);
  assert.deepEqual(g.sites[node].greens, { [cut]: 120 });
  const only = g.links.filter(
    (l) =>
      l.mode === "road" &&
      ((l.b === node && l.a === 3) || (l.a === node && l.b === 3)),
  );
  assert.equal(only.length, 0);
  validate(structuredClone(g));
  // A fresh link back to the city comes back with the base green.
  build(g, node, 3, "road");
  assert.equal(g.sites[node].greens[3], undefined);
  validate(structuredClone(g));
});

test("removing another node renumbers the neighbour keys of own greens", () => {
  const g = newGame(1950);
  // A spare road node without links; ids climb from 9.
  const first = addJunction(g, "road", { x: -55, z: -35 });
  assert.equal(first, 9);
  const owner = addJunction(g, "road", { x: -48, z: -35 });
  const neighbour = addJunction(g, "road", { x: -41, z: -35 });
  build(g, owner, neighbour, "road");
  build(g, neighbour, 1, "road");
  build(g, owner, 1, "road");
  build(g, owner, 4, "road");
  setSignalGreen(g, owner, 120, neighbour);
  assert.deepEqual(g.sites[owner].greens, { [neighbour]: 120 });
  removeJunction(g, first);
  const shifted = owner - 1;
  assert.equal(g.sites[shifted].name, "Узел " + (owner - first));
  assert.deepEqual(g.sites[shifted].greens, { [neighbour - 1]: 120 });
  validate(structuredClone(g));
});
