import test from "node:test";
import assert from "node:assert/strict";
import { clock, date } from "../src/clock.js";
test("fixed simulation time across frame rates and pause", () => {
  for (const fps of [15, 30, 60, 144]) {
    let tick = 0;
    const advance = clock(() => tick++);
    advance(30, 0);
    for (let i = 0; i < fps; i++) advance(1 / fps, 4);
    assert.equal(tick, 40);
  }
});
test("calendar advances after 100 ticks", () => {
  assert.equal(date(0), date(99));
  assert.notEqual(date(0), date(100));
});

test("a delayed frame cannot trigger an unbounded catch-up burst", () => {
  let ticks = 0;
  const advance = clock(() => ticks++, 4);
  advance(120.05, 1);
  assert.equal(ticks, 4);
  advance(0.05, 1);
  assert.equal(ticks, 5);
  advance(0, 0);
  assert.equal(ticks, 5);
});
