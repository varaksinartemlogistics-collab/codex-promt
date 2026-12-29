import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, build, quote, buy, step, validate } from "../src/sim.js";
import { length, alignment, segment } from "../src/alignment.js";
import { position } from "../src/traffic.js";
import { encode, decode } from "../src/storage.js";
test("curves affect construction, movement, operating costs and saves but not delivery rates", () => {
  for (const mode of ["rail", "road"]) {
    const results = [0, 0.24].map((bend) => {
      const g = newGame();
      const price = quote(g, 1, 2, mode, bend);
      const link = build(g, 1, 2, mode, bend);
      const path = alignment(g, link);
      assert.deepEqual(segment(g, 2, 1, mode), path.slice().reverse());
      const line = buy(g, 1, 2, mode);
      assert.equal(length(path), line.length);
      while (!line.trips && g.tick < 200) {
        step(g);
        const p = position(g, line);
        assert.ok(Number.isFinite(p.x + p.z));
      }
      assert.ok(line.trips);
      assert.deepEqual(decode(encode(g)), g);
      return {
        price,
        tick: g.tick,
        revenue: g.ledger.at(-1).amount,
        profit: line.profit,
      };
    });
    const [a, b] = results;
    assert.ok(b.price > a.price && b.tick > a.tick && b.profit < a.profit);
    assert.equal(a.revenue, b.revenue);
  }
});
test("invalid curve cannot charge the company or be loaded", () => {
  const g = newGame();
  assert.throws(() => build(g, 1, 2, "road", NaN));
  assert.equal(g.balance, 5000000);
  g.links[0].bend = 2;
  assert.throws(() => validate(g));
});
