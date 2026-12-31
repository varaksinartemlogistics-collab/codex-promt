import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  emptyReturnFactor,
  legCost,
  newGame,
  roundTripCost,
  step,
  validate,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

test("an empty return trip costs less than a loaded one", () => {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  const line = buy(g, 1, 2, "road");
  const loaded = legCost({ ...line, returning: false, load: 8 });
  const back = legCost({ ...line, returning: true, load: 0 });
  assert.equal(emptyReturnFactor, 0.4);
  assert.equal(loaded, Math.ceil(line.length * 85));
  assert.equal(back, Math.ceil(line.length * 85 * emptyReturnFactor));
  assert.ok(back < loaded);
  assert.equal(roundTripCost(line), loaded + back);
});

test("only an empty return is cheaper: a loaded return and an outbound pay full", () => {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  const line = buy(g, 1, 2, "road");
  const full = Math.ceil(line.length * 85);
  assert.equal(legCost({ ...line, returning: true, load: 5 }), full);
  assert.equal(legCost({ ...line, returning: false, load: 0 }), full);
  assert.equal(legCost({ ...line, returning: false, load: 8 }), full);
});

test("extra wagons raise the empty return too", () => {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  const line = buy(g, 0, 3, "rail");
  const base = legCost({ ...line, returning: true, load: 0 });
  const long = legCost({ ...line, returning: true, load: 0, wagons: 5 });
  assert.ok(Math.abs(long - base * 1.4) <= 1);
});

test("the ledger charges every freight return at the empty rate", () => {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  const line = buy(g, 1, 2, "road");
  g.sites[1].stock = 24;
  const entries = () => g.ledger.filter((e) => e.label === "Рейс №" + line.id);
  for (let i = 0; i < 5000 && !(line.trips >= 2 && entries().length >= 4); i++)
    step(g);
  const loaded = Math.ceil(line.length * 85);
  const back = Math.ceil(line.length * 85 * emptyReturnFactor);
  const list = entries();
  assert.ok(list.length >= 4, "two round trips are recorded");
  for (let i = 0; i < 4; i++)
    assert.equal(list[i].amount, i % 2 === 0 ? -loaded : -back);
  validate(g);
  assert.deepEqual(decode(encode(g)), g);
});
