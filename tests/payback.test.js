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

// Chains: [0] one truck on the Zarechye leg, [2] two trucks there.
const city = (r) => +r.loads.split(" / ")[1];

test("a small city still takes little: a second truck carries less and loses", () => {
  const [one, two] = [chains[0], chains[2]].map((c) => measure(c, 120));
  assert.ok(city(two) < city(one));
  assert.ok(two.perDay < one.perDay);
});

test("a big city repays a second truck on the city leg", () => {
  const [one, two] = [chains[0], chains[2]].map((c) =>
    measure(c, 120, 0, 10000),
  );
  assert.ok(two.perDay > one.perDay * 1.3, `${two.perDay} vs ${one.perDay}`);
  assert.ok(city(two) > 7, "the second truck leaves nearly full");
  assert.ok(two.toTowns > one.toTowns * 1.5);
  // Overbuying still does not pay: a fleet of six earns less than two trucks.
  const six = measure(chains[3], 120, 0, 10000);
  assert.ok(six.perDay < two.perDay);
});

test("a big city makes a train to the mill pay back", () => {
  const start = measure(chains[8], 120);
  const big = measure(chains[8], 120, 0, 10000);
  // 39 days against 76 at 120 days with the empty return discount.
  assert.ok(
    big.payback < start.payback * 0.55,
    `${big.payback} vs ${start.payback}`,
  );
  assert.ok(big.payback < 100);
});

test("good chains on the map as it is do not pay back faster", () => {
  // Over a year with the empty return discount and the city handling fee:
  // 31 days for brick to Zarechye, 28 for brick to three cities, 33 for flour
  // by truck (35, 33 and 41 before those two changes).
  const days = [
    [chains[0], 29, 34],
    [chains[7], 26, 31],
    [chains[9], 31, 36],
  ];
  for (const [chain, low, high] of days) {
    const { payback } = measure(chain, 365);
    assert.ok(payback >= low && payback <= high, `${chain[0]}: ${payback}`);
  }
});
