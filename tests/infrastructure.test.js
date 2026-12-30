import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  demolish,
  linesUsingLink,
  newGame,
  previewRebuild,
  rebuild,
  route,
  step,
} from "../src/sim.js";
import { report } from "../src/finance.js";
import { encode, decode } from "../src/storage.js";

test("protect every segment on a multi-stop assigned route", () => {
  const g = newGame(1950);
  buy(g, 3, 6, "road");
  const link = g.links[0]; // 0 → 3 is used in reverse
  assert.deepEqual(linesUsingLink(g, link), g.lines);
  const old = encode(g);
  assert.throws(() => demolish(g, link), /№1/);
  assert.throws(() => rebuild(g, link, 0.13), /№1/);
  assert.equal(encode(g), old);
});

test("rebuild and demolition preserve other lines and round trip through saves", () => {
  const g = newGame(1950);
  const line = buy(g, 0, 3, "road");
  for (let i = 0; i < 50; i++) step(g);
  const traffic = structuredClone(line);
  const link = g.links[1];
  const before = g.balance;
  const { cost } = previewRebuild(g, link, 0.13);
  assert.throws(() => rebuild(g, link, 0), /Измените изгиб/);
  const replacement = rebuild(g, link, 0.13);
  assert.equal(g.balance, before - cost);
  assert.equal(report(g)[0].assets, -220000 - cost);
  assert.equal(g.links[1], replacement);
  assert.deepEqual(decode(encode(g)).links, g.links);
  assert.throws(() => demolish(g, link), /больше не существует/);
  demolish(g, replacement);
  assert.equal(g.balance, before - cost);
  assert.deepEqual(g.lines[0], traffic);
  assert.throws(() => route(g, 0, 6, "road"), /соедините/);
  assert.deepEqual(decode(encode(g)), g);
  build(g, 0, 6, "road", 0.13);
  assert.deepEqual(route(g, 0, 6, "road"), [0, 6]);
});

test("failed replacement leaves the network and ledger intact", () => {
  const g = newGame(1950);
  const link = g.links[1];
  g.balance = 0;
  const before = structuredClone(g);
  assert.throws(() => rebuild(g, link, 0.33), /Недопустимый изгиб/);
  assert.throws(() => rebuild(g, link, 0.13), /Недостаточно средств/);
  assert.deepEqual(g, before);
});
