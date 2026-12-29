import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, buy, step, validate } from "../src/sim.js";
import { encode, decode } from "../src/storage.js";
import { inspectPlan } from "../src/planning.js";

function legacy() {
  // 0.1.0 allowed an unbent rail on the existing intercity road.
  const g = newGame(1950);
  g.links.push({ a: 3, b: 0, mode: "rail" });
  return g;
}

function migrate(g) {
  const next = decode(encode(g));
  assert.equal(validate(next), next);
  assert.deepEqual(decode(encode(next)), next);
  const expected = structuredClone(g);
  for (const [i, l] of next.lines.entries()) {
    const old = expected.lines[i];
    assert.ok(
      Math.abs(l.distance / l.length - old.distance / old.length) < 1e-14,
    );
    old.length = l.length;
    old.distance = l.distance;
  }
  for (const [i, link] of next.links.entries()) {
    const previous = expected.links[i];
    if (previous.bend === link.bend) continue;
    assert.equal(link.mode, "rail");
    assert.equal(
      inspectPlan(
        { ...next, links: next.links.filter((l) => l !== link) },
        link,
      ),
      null,
    );
    previous.bend = link.bend;
  }
  // Includes passenger queues, loads, line IDs, directions and all payments.
  assert.deepEqual(next, expected);
  return next;
}

test("legacy 0→3 moving bus and train separate without charges or lost passengers", () => {
  const g = legacy();
  const bus = buy(g, 0, 3, "road"),
    train = buy(g, 0, 3, "rail");
  for (let i = 0; i < 20; i++) step(g);
  assert.ok(bus.load && train.load && bus.distance && train.distance);
  const next = migrate(g);
  assert.deepEqual(next.lines[0], bus);
  assert.ok(next.lines[1].length > train.length);
  for (let i = 0; i < 140; i++) step(next);
  assert.ok(next.lines.every((line) => line.trips >= 1));
  validate(next);
});

test("reversed multi-leg alignment preserves exact platform distance and returning progress", () => {
  const g = legacy();
  g.links.push({ a: 0, b: 6, mode: "rail", bend: 0 });
  const train = buy(g, 6, 3, "rail");
  assert.deepEqual(train.path, [6, 0, 3]);
  while (!train.returning && g.tick < 300) step(g);
  assert.ok(train.returning && train.wait);
  const waiting = migrate(g).lines[0];
  assert.equal(waiting.length, waiting.distance);
  assert.ok(waiting.length > train.length);
  for (let i = 0; i < 30; i++) step(g);
  assert.ok(train.load && train.returning && train.distance < train.length);
  const returning = migrate(g).lines[0];
  assert.equal(returning.length, waiting.length);
});

test("no safe corridor leaves the original network playable and unchanged", () => {
  const g = newGame(1950);
  g.links = [
    [1, 0],
    [3, 1],
    [4, 0],
    [6, 1],
  ].map(([a, b]) => ({ a, b, mode: "road" }));
  g.links.push({ a: 1, b: 0, mode: "rail" });
  assert.deepEqual(migrate(g), g);
});

test("diverging road bridges at the logging site leave each other's guardrails clear", () => {
  const g = newGame(1950);
  g.links.push({ a: 7, b: 8, mode: "road", bend: 0 });
  const logs = buy(g, 7, 8, "road");
  const crossing = { a: 7, b: 0, mode: "road", bend: -0.13 };
  assert.match(inspectPlan(g, crossing), /мосту/);
  g.links.push(crossing);
  const next = decode(encode(g));
  assert.notEqual(next.links.at(-1).bend, crossing.bend);
  assert.deepEqual(next.lines[0], logs);
  assert.deepEqual(next.ledger, g.ledger);
  assert.equal(
    inspectPlan({ ...next, links: next.links.slice(0, -1) }, next.links.at(-1)),
    null,
  );
  assert.deepEqual(decode(encode(next)), next);
});
