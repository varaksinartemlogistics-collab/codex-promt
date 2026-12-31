import test from "node:test";
import assert from "node:assert/strict";
import { build, buy, newGame, step, validate } from "../src/sim.js";
import { handlingFee, market, orderValue } from "../src/market.js";
import { decode, encode } from "../src/storage.js";

const span = (g, a, b) =>
  Math.hypot(g.sites[a].x - g.sites[b].x, g.sites[a].z - g.sites[b].z);

test("a city pays a fixed fee for every unit, whatever the distance", () => {
  assert.equal(handlingFee, 300);
  for (const [type, base] of [
    ["brick", 50],
    ["mill", 44],
    ["sawmill", 48],
  ]) {
    // At zero distance only the fee remains; it is per unit, not per trip.
    assert.equal(orderValue(type, 48, 8, 0), 8 * handlingFee);
    assert.equal(orderValue(type, 48, 16, 0), 16 * handlingFee);
    assert.equal(
      orderValue(type, 48, 8, 10),
      Math.floor(8 * (10 * (base + 96 - 8 - 1) + handlingFee)),
    );
    // A short leg gains a larger share of its income from the fee than a long one.
    const avg = base + 96 - 8 - 1;
    const short = orderValue(type, 48, 8, 20);
    const long = orderValue(type, 48, 8, 60);
    const share = (value, distance) =>
      (value - Math.floor(8 * distance * avg)) / value;
    assert.ok(share(short, 20) > share(long, 60));
  }
});

test("a city delivery is paid with the fee, saved and loaded", () => {
  const g = newGame(1950);
  build(g, 2, 0, "road");
  g.sites[2].stock = 20;
  const line = buy(g, 2, 0, "road");
  const open = market(g, 0, "brick").open;
  for (let i = 0; i < 200 && !g.cargo?.batches.length; i++) step(g);
  const [batch] = g.cargo.batches;
  assert.equal(
    batch.value,
    orderValue("brick", open, batch.units, span(g, 2, 0)),
  );
  assert.ok(batch.value > Math.floor(batch.units * span(g, 2, 0) * 137));
  validate(g);
  assert.deepEqual(decode(encode(g)), g);
});

test("validation allows the fee and rejects anything above it", () => {
  const g = newGame(1950);
  build(g, 2, 0, "road");
  g.sites[2].stock = 20;
  buy(g, 2, 0, "road");
  for (let i = 0; i < 200 && !g.cargo?.batches.length; i++) step(g);
  const [batch] = g.cargo.batches;
  const limit = batch.units * (span(g, 2, 0) * 145 + handlingFee + 1);
  const ok = structuredClone(g);
  ok.cargo.batches[0].value = Math.floor(limit);
  validate(ok);
  const bad = structuredClone(g);
  bad.cargo.batches[0].value = Math.floor(limit) + 1;
  assert.throws(() => validate(bad), /Повреждены партии грузов/);
});
