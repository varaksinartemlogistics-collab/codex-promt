import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  demolish,
  insertJunction,
  insertSiding,
  newGame,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";
import { maxJunctions } from "../src/junctions.js";
import { itinerary, length as measure } from "../src/alignment.js";
import { splice } from "../src/splice.js";
import { encode, decode } from "../src/storage.js";

const run = (g, ticks) => {
  for (let i = 0; i < ticks; i++) step(g);
};
const trips = (g) => g.lines.reduce((n, l) => n + l.trips, 0);
const moving = (g) => g.lines.filter((l) => !l.wait && l.queuedAt == null);

function busy(mode, bend = 0) {
  const g = newGame(1950);
  // Only the new track joins the two towns.
  demolish(g, g.links[1]);
  const link = build(g, 0, 6, mode, bend);
  for (let i = 0; i < 2; i++) {
    buy(g, 0, 6, mode);
    buy(g, 6, 0, mode);
  }
  run(g, 37);
  return { g, link };
}

function spot(g, link) {
  for (let d = 0; d < 0.5; d += 0.01)
    for (const share of [0.5 + d, 0.5 - d])
      if (!splice(g, link, share, false).problem) return share;
}

function along(points, at) {
  for (let i = 1; ; i++) {
    const size = measure([points[i - 1], points[i]]);
    if (at <= size || i === points.length - 1) {
      const t = at / size;
      return {
        x: points[i - 1].x + t * (points[i].x - points[i - 1].x),
        z: points[i - 1].z + t * (points[i].z - points[i - 1].z),
      };
    }
    at -= size;
  }
}

for (const mode of ["road", "rail"])
  test(`a node is cut into a busy ${mode} for free, vehicles and course unchanged`, () => {
    for (const bend of [0, 0.2, -0.3]) {
      const { g, link } = busy(mode, bend);
      assert.ok(moving(g).length > 0);
      const course = itinerary(g, [0, 6], mode);
      const before = structuredClone(g);
      insertJunction(g, link, spot(g, link));
      const node = g.sites.length - 1;
      assert.equal(g.sites[node].type, "junction");
      assert.equal(g.sites[node].mode, mode);
      assert.equal(g.sites[node].siding, undefined);
      assert.equal(g.balance, before.balance);
      assert.deepEqual(g.ledger, before.ledger);
      assert.equal(g.links.length, before.links.length + 1);
      g.lines.forEach((l, i) => {
        const old = before.lines[i];
        assert.deepEqual(l.path, [l.a, node, l.b]);
        assert.ok(Math.abs(l.length - old.length) < 1e-9);
        assert.ok(Math.abs(l.distance - old.distance) < 1e-9);
      });
      const split = itinerary(g, [0, node, 6], mode);
      for (let at = 0; at < measure(course); at += 0.7) {
        const a = along(course, at),
          b = along(split, at);
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-9, "course moved");
      }
      const copy = decode(encode(g));
      assert.deepEqual(copy, g);
      const reference = structuredClone(before);
      run(g, 3000);
      run(copy, 3000);
      run(reference, 3000);
      assert.deepEqual(validate(g), copy);
      // The same trains run the same course, so the node changes nothing.
      assert.equal(trips(g), trips(reference));
      assert.ok(trips(g) > trips(before));
    }
  });

test("a branch leaves the node and a new line runs over it", () => {
  for (const mode of ["road", "rail"]) {
    const { g, link } = busy(mode);
    insertJunction(g, link, spot(g, link));
    const node = g.sites.length - 1;
    // Заречье lies east: the branch runs from the middle of the line there.
    build(g, node, 3, mode);
    const line = buy(g, 6, 3, mode);
    assert.deepEqual(line.path, [6, node, 3]);
    const old = trips(g);
    run(g, 4000);
    assert.ok(line.trips > 0, mode + " branch line never arrived");
    assert.ok(
      g.lines.filter((l) => l !== line).every((l) => l.trips > 0),
      "the main line stopped",
    );
    assert.ok(trips(g) > old);
    assert.deepEqual(decode(encode(g)), g);
  }
});

test("a node then a siding is the same as a siding at once", () => {
  const { g, link } = busy("rail");
  const share = spot(g, link);
  const once = structuredClone(g);
  insertSiding(once, once.links.at(-1), share);
  insertJunction(g, link, share);
  upgradeSiding(g, g.sites.length - 1);
  assert.deepEqual(g, once);
});

test("a node that cannot be cut in leaves the game untouched", () => {
  const { g, link } = busy("road");
  const refused = (act, message) => {
    const before = structuredClone(g);
    assert.throws(act, message);
    assert.deepEqual(g, before);
  };
  refused(() => insertJunction(g, link, 0.02), /Слишком близко/);
  refused(() => insertJunction(g, { ...link }, 0.5), /больше не существует/);
  refused(() => insertSiding(g, link, 0.5), /только на железной/);
  const full = structuredClone(g);
  for (let i = 0; i < maxJunctions; i++) full.sites.push({ type: "junction" });
  assert.match(
    splice(full, full.links.at(-1), 0.5, false).problem,
    /предел узлов/,
  );
});
