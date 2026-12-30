import test from "node:test";
import assert from "node:assert/strict";
import { build, buy, newGame, step, upgradeTerminal } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { report } from "../src/finance.js";
import { terminalStatus } from "../src/terminals.js";

function prepare() {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  build(g, 0, 6, "rail");
  const a = buy(g, 0, 3, "rail");
  const b = buy(g, 0, 6, "rail");
  for (let i = 0; i < 10; i++) step(g);
  return { g, a, b };
}

test("departures on disjoint tracks share station capacity and preserve it on reload", () => {
  const { g, a, b } = prepare();
  assert.ok(a.load);
  assert.equal(b.load, 0);
  assert.deepEqual(terminalStatus(g, 0, "rail"), {
    waiting: 1,
    interval: 18,
    delay: 18,
  });
  const restored = decode(encode(g));
  for (let i = 0; i < 18; i++) {
    step(g);
    step(restored);
  }
  assert.ok(b.load);
  assert.equal(g.sites[0].lastDispatch.rail, 28);
  assert.deepEqual(g, restored);
});

test("buying terminal equipment shortens the slot and books the exact investment once", () => {
  const { g, b } = prepare();
  const before = report(g)[0].assets;
  upgradeTerminal(g, 0);
  assert.equal(report(g)[0].assets, before - 300_000);
  assert.equal(terminalStatus(g, 0, "rail").delay, 8);
  const updated = encode(g);
  assert.throws(() => upgradeTerminal(g, 0), /уже/);
  assert.throws(() => upgradeTerminal(g, 4), /подъездной/);
  assert.equal(encode(g), updated);
  // The only platform is free once the first train leaves, so the second one
  // still needs its full 10-tick stop, longer than the shortened slot.
  for (let i = 0; i < 10; i++) step(g);
  assert.ok(b.load);
});
