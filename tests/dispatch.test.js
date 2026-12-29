import test from "node:test";
import assert from "node:assert/strict";
import {
  newGame,
  build,
  buy,
  step,
  sharedTrack,
  sell,
  validate,
} from "../src/sim.js";
import { encode, decode } from "../src/storage.js";
test("opposing trains queue without loading, retain priority on reload and eventually depart", () => {
  const g = newGame(11);
  build(g, 0, 3, "rail");
  build(g, 3, 6, "rail");
  const first = buy(g, 0, 6, "rail"),
    second = buy(g, 6, 3, "rail"),
    third = buy(g, 3, 0, "rail");
  for (let i = 0; i < 11; i++) step(g);
  assert.equal(first.wait, 0);
  assert.equal(second.queuedAt, 10);
  assert.equal(third.queuedAt, 10);
  assert.equal(second.load, 0);
  assert.equal(second.profit, 0);
  const copy = decode(encode(g));
  for (let i = 0; i < 2000; i++) {
    step(g);
    step(copy);
    const active = g.lines.filter((l) => !l.wait);
    for (const line of active)
      for (const other of active)
        if (line !== other) assert.ok(!sharedTrack(line, other));
  }
  assert.ok(g.lines.every((l) => l.trips > 1));
  assert.deepEqual(validate(g), copy);
});
test("unrelated services operate in parallel and queued trains can be sold", () => {
  const g = newGame();
  build(g, 0, 3, "rail");
  build(g, 3, 6, "rail");
  buy(g, 0, 3, "rail");
  buy(g, 6, 3, "rail");
  const waiting = buy(g, 3, 0, "rail");
  for (let i = 0; i < 11; i++) step(g);
  assert.equal(g.lines.filter((l) => !l.wait).length, 2);
  sell(g, waiting.id);
  assert.equal(validate(g).lines.length, 2);
});
