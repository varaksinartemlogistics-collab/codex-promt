import test from "node:test";
import assert from "node:assert/strict";
import { newGame, build, plan, buy, step } from "../src/sim.js";
import { alignment } from "../src/alignment.js";
import { clearance } from "../src/planning.js";
import { encode, decode } from "../src/storage.js";
test("protect the brick works, show exact bypass price and reject before charging", () => {
  const g = newGame(1950);
  const before = encode(g);
  assert.throws(() => build(g, 1, 0, "road", 0), /Кирпичный/);
  assert.equal(encode(g), before);
  const proposal = plan(g, 1, 0, "road");
  const link = build(g, 1, 0, "road");
  assert.deepEqual(link, proposal.link);
  assert.equal(5000000 - g.balance, proposal.cost);
  assert.ok(clearance(g.sites[2], alignment(g, link)) >= 7.7);
});
test("new parallel rail avoids existing bridge road and does not change bus itinerary", () => {
  for (const [a, b] of [
    [0, 3],
    [3, 0],
  ]) {
    const g = newGame(1950);
    const bus = buy(g, 0, 3, "road");
    for (let i = 0; i < 20; i++) step(g);
    const before = encode(g);
    assert.throws(() => build(g, a, b, "rail", 0), /дорогу/);
    assert.equal(encode(g), before);
    const road = structuredClone(g.links[0]);
    const link = build(g, a, b, "rail");
    assert.ok(link.bend * (a < b ? 1 : -1) > 0);
    assert.deepEqual(road, g.links[0]);
    assert.deepEqual(bus, decode(before).lines[0]);
    assert.deepEqual(decode(encode(g)), g);
  }
});
