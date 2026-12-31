import test from "node:test";
import assert from "node:assert/strict";
import {
  addPlatform,
  addVehicle,
  build,
  buy,
  newGame,
  setPriority,
  step,
  validate,
} from "../src/sim.js";
import { addJunction } from "../src/junctions.js";
import { takePlatform } from "../src/platforms.js";
import {
  goesFirst,
  normalPriority,
  patience,
  priorityLabels,
  setPatience,
} from "../src/priority.js";
import { decode, encode } from "../src/storage.js";

// City 0 to towns 3 and 6 through one junction: the routes share the first
// link, so their trains compete for the same first section.
function shared() {
  const g = newGame(1950);
  const j = addJunction(g, "rail", { x: -5, z: -10 });
  build(g, 0, j, "rail", 0);
  build(g, j, 3, "rail", 0);
  build(g, j, 6, "rail", 0);
  addPlatform(g, 0);
  addPlatform(g, 0);
  g.sites[0].waiting[3] = 60;
  g.sites[0].waiting[6] = 60;
  g.sites[0].stock = 120;
  return g;
}

// A third train holds the shared section; the older train a (0 → 3) and the
// newer train b (0 → 6) queue for it. Returns which of them leaves first.
function contest({ bPriority, aPriority, wait } = {}) {
  const g = shared();
  const c = buy(g, 0, 3, "rail");
  const a = buy(g, 0, 3, "rail");
  const b = buy(g, 0, 6, "rail");
  if (aPriority) setPriority(g, a.id, aPriority);
  if (bPriority) setPriority(g, b.id, bPriority);
  const usual = patience;
  if (wait !== undefined) setPatience(wait);
  try {
    for (let i = 0; i < 5000 && c.trips < 1; i++) step(g);
    for (let i = 0; i < 5000 && !(a.load || b.load); i++) step(g);
    validate(g);
    return { a: a.load > 0, b: b.load > 0 };
  } finally {
    setPatience(usual);
  }
}

test("goesFirst: higher rank first, then older request, then lower id", () => {
  const g = { tick: 500 };
  const low = { id: 1, priority: 1 };
  const normal = { id: 2 };
  const high = { id: 3, priority: 3 };
  assert.equal(goesFirst(g, high, normal, 400, 10), true);
  assert.equal(goesFirst(g, normal, high, 10, 400), false);
  assert.equal(goesFirst(g, normal, low, 400, 10), true);
  assert.equal(goesFirst(g, low, normal, 10, 400), false);
  assert.equal(goesFirst(g, normal, { id: 4 }, 10, 10), true);
  assert.equal(goesFirst(g, { id: 4 }, normal, 10, 10), false);
  // Waited patience ticks: treated as the oldest, whatever the rank.
  const late = { tick: 1000 };
  assert.equal(goesFirst(late, low, high, 300, 950), true);
  // Both aged: the older request wins.
  assert.equal(goesFirst(late, high, low, 400, 300), false);
  assert.equal(goesFirst(late, low, high, 300, 400), true);
  assert.equal(priorityLabels[normalPriority], "Обычный");
});

test("patience can be switched off for measurement", () => {
  const usual = patience;
  try {
    setPatience(Infinity);
    const g = { tick: 1e9 };
    assert.equal(
      goesFirst(g, { id: 1, priority: 1 }, { id: 2 }, 0, 900),
      false,
    );
  } finally {
    setPatience(usual);
  }
});

test("a high priority train overtakes an older normal one for the section", () => {
  // Without priority the older train a goes first.
  assert.deepEqual(contest(), { a: true, b: false });
  // The newer train b with high priority goes first.
  assert.deepEqual(contest({ bPriority: 3 }), { a: false, b: true });
  // A low priority older train yields to a newer normal one.
  assert.deepEqual(contest({ aPriority: 1 }), { a: false, b: true });
  // Once the low priority train has waited patience ticks, it is not starved.
  assert.deepEqual(contest({ aPriority: 1, bPriority: 3, wait: 5 }), {
    a: true,
    b: false,
  });
});

test("a high priority train takes a free platform before an older one", () => {
  const platform = (high) => {
    const g = newGame(1950);
    const j = addJunction(g, "rail", { x: -5, z: -10 });
    build(g, 0, j, "rail", 0);
    build(g, j, 3, "rail", 0);
    build(g, j, 6, "rail", 0);
    const a = buy(g, 0, 3, "rail");
    const b = buy(g, 0, 6, "rail");
    if (high) setPriority(g, b.id, 3);
    g.tick = 10;
    Object.assign(a, { wait: 1, arrivedAt: 5 });
    Object.assign(b, { wait: 1, arrivedAt: 6 });
    return { g, a, b };
  };
  const normal = platform(false);
  assert.equal(takePlatform(normal.g, normal.b), false);
  assert.equal(takePlatform(normal.g, normal.a), true);
  const high = platform(true);
  assert.equal(takePlatform(high.g, high.b), true);
  assert.equal(takePlatform(high.g, high.a), false);
});

test("priority belongs to the route and is copied to new vehicles", () => {
  const g = shared();
  const a = buy(g, 0, 3, "rail");
  const mate = addVehicle(g, a.id);
  setPriority(g, a.id, 3);
  assert.equal(a.priority, 3);
  assert.equal(mate.priority, 3);
  assert.equal(addVehicle(g, a.id).priority, 3);
  assert.equal(buy(g, 0, 3, "rail").priority, 3);
  // Another route keeps its own priority.
  const b = buy(g, 0, 6, "rail");
  assert.equal(b.priority, undefined);
  // Normal is stored as no field at all.
  setPriority(g, a.id, normalPriority);
  assert.equal(a.priority, undefined);
  assert.equal(mate.priority, undefined);
  validate(g);
  assert.deepEqual(decode(encode(g)), g);
});

test("priority rejects roads, bad values and sold lines", () => {
  const g = shared();
  const rail = buy(g, 0, 3, "rail");
  build(g, 1, 2, "road");
  const road = buy(g, 1, 2, "road");
  assert.throws(() => setPriority(g, road.id, 3), /только у поездов/);
  assert.throws(() => setPriority(g, rail.id, 2.5), /Недопустимый/);
  for (const bad of [0, 4, "3", null, undefined])
    assert.throws(() => setPriority(g, rail.id, bad), /Недопустимый/);
  assert.throws(() => setPriority(g, 999, 3), /недоступна/);
  setPriority(g, rail.id, 3);
  rail.selling = true;
  assert.throws(() => setPriority(g, rail.id, 1), /недоступна/);
});

test("validation rejects stored priorities that are not 1 or 3 on a rail line", () => {
  const g = shared();
  const a = buy(g, 0, 3, "rail");
  setPriority(g, a.id, 3);
  validate(g);
  for (const damage of [
    (s) => (s.lines[0].priority = 2),
    (s) => (s.lines[0].priority = 0),
    (s) => (s.lines[0].priority = 4),
    (s) => (s.lines[0].priority = "high"),
    (s) => (s.lines[0].priority = null),
    (s) => {
      build(s, 1, 2, "road");
      const road = buy(s, 1, 2, "road");
      road.priority = 3;
    },
  ]) {
    const copy = structuredClone(g);
    damage(copy);
    assert.throws(() => validate(copy), /Повреждённое сохранение/);
  }
});
