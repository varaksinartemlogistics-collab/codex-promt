import assert from "node:assert/strict";
import test from "node:test";
import {
  newGame,
  step,
  buy,
  build,
  sell,
  setLoadingLimit,
  tripRevenue,
  validate,
} from "../src/sim.js";
import { handlingFee, market, orderValue } from "../src/market.js";
import { encode, decode } from "../src/storage.js";

function setup(stock = 120) {
  const g = newGame(1950);
  g.sites[5].stock = stock;
  g.sites[5].delivered = stock;
  return g;
}
// These tests are about orders and stock, not about waiting for a full load,
// which new freight routes now do by default.
function noWait(g, ...lines) {
  for (const line of lines) setLoadingLimit(g, line.id, 0);
}
function advance(g, n) {
  for (let i = 0; i < n; i++) step(g);
}
function supply(g, qty) {
  const city = g.sites[0];
  city.supplies = { mill: qty };
  city.delivered = qty;
  city.population += qty * 2;
}

test("road and rail share one order book; no fee or loading while saturated", () => {
  const g = setup();
  supply(g, 38);
  build(g, 5, 0, "rail");
  const truck = buy(g, 5, 0, "road");
  const train = buy(g, 5, 0, "rail");
  const waiting = buy(g, 5, 0, "road");
  noWait(g, truck, train, waiting);
  advance(g, 40);
  assert.deepEqual([truck.load, train.load, waiting.load], [8, 2, 0]);
  assert.deepEqual([truck.order, train.order], [10, 2]);
  assert.equal(waiting.profit, 0);
  assert.equal(g.sites[5].stock, 110);
  assert.deepEqual(market(g, 0, "mill"), {
    open: 0,
    stock: 38,
    inbound: 10,
    rate: 0,
    daily: 4,
  });
  assert.equal(market(g, 3, "mill").open, 48);
  assert.equal(market(g, 0, "brick").open, 48);
  const restored = decode(encode(g));
  advance(g, 60);
  advance(restored, 60);
  assert.deepEqual(restored, g);
  assert.equal(waiting.load, 4);
  assert.equal(g.sites[0].supplies.mill, 44);
  assert.equal(waiting.order, 4);
  validate(g);
});

test("the tariff recovers with consumption but the dispatched value survives sale and reload", () => {
  const g = setup();
  supply(g, 30);
  const l = buy(g, 5, 0, "road");
  g.tick = 80;
  const rate = market(g, 0, "mill").rate;
  advance(g, 10);
  assert.ok(market(g, 0, "mill").rate < rate);
  const quoted = tripRevenue(g, l);
  const balance = g.balance;
  sell(g, l.id);
  const restored = decode(encode(g));
  advance(restored, 10);
  assert.equal(market(restored, 0, "mill").open, 14);
  assert.equal(tripRevenue(restored, restored.lines[0]), quoted);
  advance(restored, 90);
  assert.equal(restored.lines.length, 0);
  assert.equal(restored.balance, balance + quoted + 108000);
  assert.equal(restored.sites[0].supplies.mill, 34);
  assert.equal(
    restored.ledger.filter((e) => e.label.startsWith("Мука")).length,
    1,
  );
  validate(restored);
});

test("a full city keeps cargo at the mill until consumption reopens orders", () => {
  const g = setup();
  supply(g, 48);
  const line = buy(g, 5, 0, "road");
  noWait(g, line);
  const balance = g.balance;
  advance(g, 99);
  assert.equal(line.load, 0);
  assert.equal(g.balance, balance);
  assert.equal(g.sites[5].stock, 120);
  advance(g, 1);
  assert.equal(line.load, 4);
  assert.equal(g.sites[5].stock, 116);
  assert.equal(line.order, 4);
});

test("splitting an order and bending the route cannot earn extra income", () => {
  const g = setup();
  const { x, z } = g.sites[0];
  const dist = Math.hypot(x - g.sites[5].x, z - g.sites[5].z);
  for (const type of ["brick", "mill", "sawmill"]) {
    const combined = orderValue(type, 48, 24, dist);
    assert.ok(
      orderValue(type, 48, 8, dist) + orderValue(type, 40, 16, dist) <=
        combined,
    );
    assert.ok(orderValue(type, 24, 24, dist) < combined);
  }
  const line = buy(g, 5, 0, "road");
  advance(g, 10);
  assert.equal(
    tripRevenue(g, { ...line, length: 500 }),
    Math.floor(8 * (dist * (138 - 7) + handlingFee)),
  );
});

test("legacy shipments settle at 145 once and are consumed on arrival", () => {
  const g = setup();
  const line = buy(g, 5, 0, "road");
  advance(g, 10);
  delete line.order;
  const restored = decode(encode(g));
  assert.equal(market(restored, 0, "mill").open, 40);
  const payout = Math.floor(145 * line.load * line.length);
  advance(restored, 90);
  assert.equal(market(restored, 0, "mill").open, 48);
  assert.equal(
    restored.ledger.find((e) => e.label === "Мука №1").amount,
    payout,
  );
  assert.equal(restored.sites[0].delivered, 8);
  advance(restored, 80);
  assert.equal(restored.lines[0].order, 48);
  validate(restored);
});

test("legacy overflow blocks fresh orders until there is room", () => {
  const g = setup();
  const first = buy(g, 5, 0, "road");
  advance(g, 10);
  delete first.order;
  for (let i = 0; i < 6; i++) {
    g.lines.push({ ...first, id: g.nextId++ });
    g.sites[5].stock -= first.load;
  }
  const fresh = buy(g, 5, 0, "road");
  const restored = decode(encode(g));
  advance(restored, 30);
  const { open, inbound } = market(restored, 0, "mill");
  assert.equal(inbound, 56);
  assert.equal(open, 0);
  assert.equal(restored.lines.find((l) => l.id === fresh.id).profit, 0);
  validate(restored);
});

test("reject invalid stock, excess reservations and impossible prices on load", () => {
  const g = setup();
  supply(g, 40);
  buy(g, 5, 0, "road");
  advance(g, 10);
  for (const change of [
    (s) => (s.sites[0].supplies.mill = -1),
    (s) => (s.sites[0].supplies.coal = 0),
    (s) => (s.sites[5].supplies = {}),
    (s) => (s.lines[0].order = 49),
    (s) => (s.lines[0].order = 7),
    (s) => (s.lines[0].order = 8.5),
    (s) => supply(s, 41),
  ]) {
    const bad = structuredClone(g);
    change(bad);
    assert.throws(() => encode(bad));
  }
});
