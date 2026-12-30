import test from "node:test";
import assert from "node:assert/strict";
import { chains, measure } from "../scripts/payback.js";

// The study script must keep running against the current simulation.
test("the payback study measures every chain", () => {
  for (const chain of chains) {
    const r = measure(chain, 20);
    assert.ok(Number.isFinite(r.perDay) && r.capital > 0, chain[0]);
    assert.ok(r.payback > 0, chain[0]);
  }
});

test("a second truck on a city leg carries less per trip", () => {
  const [one, two] = [chains[0], chains[2]].map((c) => measure(c, 120));
  const city = (r) => +r.loads.split(" / ")[1];
  assert.ok(city(two) < city(one));
  assert.ok(two.perDay < one.perDay);
});
