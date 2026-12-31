import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addVehicle,
  build,
  buy,
  defaultLoadingLimit,
  loadingLimits,
  newGame,
  sell,
  setLoadingLimit,
  step,
  validate,
} from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import {
  enableLoadWait,
  leavesPartial,
  loadWaitHint,
} from "../src/load-wait.js";
import { chains, measure } from "../scripts/payback.js";

const run = (g, n) => {
  for (let i = 0; i < n; i++) step(g);
};

// FNV-1a over the state, to compare long runs without printing them.
function digest(game) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(JSON.stringify(game)))
    hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16);
}

function brick() {
  const g = newGame(1950);
  build(g, 1, 2, "road");
  return g;
}

test("the default is one of the choices in the vehicle panel", () => {
  assert.equal(defaultLoadingLimit, 100);
  assert.ok(loadingLimits.includes(defaultLoadingLimit));
});

test("a new freight route waits for a full load, a passenger route does not", () => {
  const g = brick();
  build(g, 0, 3, "rail");
  build(g, 4, 5, "rail");
  const freight = buy(g, 1, 2, "road");
  const train = buy(g, 4, 5, "rail");
  const people = buy(g, 0, 3, "rail");
  const bus = buy(g, 0, 3, "road");
  assert.equal(freight.loadingLimit, defaultLoadingLimit);
  assert.equal(train.loadingLimit, defaultLoadingLimit);
  assert.equal(people.passenger, true);
  assert.equal(people.loadingLimit, undefined);
  assert.equal(bus.loadingLimit, undefined);
  validate(g);
});

test("another vehicle on a route takes that route's setting", () => {
  const g = brick();
  const first = buy(g, 1, 2, "road");
  assert.equal(buy(g, 1, 2, "road").loadingLimit, defaultLoadingLimit);
  assert.equal(addVehicle(g, first.id).loadingLimit, defaultLoadingLimit);
  // A player who turned the wait off keeps it off for the whole route.
  const mine = brick();
  const own = buy(mine, 1, 2, "road");
  setLoadingLimit(mine, own.id, 50);
  assert.equal(buy(mine, 1, 2, "road").loadingLimit, 50);
  setLoadingLimit(mine, own.id, 0);
  for (const line of mine.lines) setLoadingLimit(mine, line.id, 0);
  assert.equal(buy(mine, 1, 2, "road").loadingLimit, undefined);
  assert.equal(addVehicle(mine, own.id).loadingLimit, undefined);
});

test("an old save keeps no loading limit and plays by the current tariffs", () => {
  const old = decode(readFileSync("tests/fixtures/legacy-save.json", "utf8"));
  assert.equal(old.lines.length, 10);
  assert.ok(old.lines.every((line) => line.loadingLimit === undefined));
  run(old, 4000);
  // On main 517f8e5 the same 600 + 4 000 steps gave b61c16f3 and 5 856 040.
  // The empty return discount (src/sim.js) and the city handling fee
  // (src/market.js) apply to old saves too; the save format is unchanged and
  // no loading limit appears on their lines.
  assert.equal(digest(old), "aea4ffdc");
  assert.equal(old.balance, 6321079);
  assert.ok(old.lines.every((line) => line.loadingLimit === undefined));
});

test("a vehicle bought onto an old route does not start waiting", () => {
  const old = decode(readFileSync("tests/fixtures/legacy-save.json", "utf8"));
  const freight = old.lines.find((line) => !line.passenger);
  assert.equal(
    buy(old, freight.a, freight.b, freight.mode).loadingLimit,
    undefined,
  );
  assert.equal(addVehicle(old, freight.id).loadingLimit, undefined);
});

test("the setting is saved and a loaded game continues identically", () => {
  const g = brick();
  const line = buy(g, 1, 2, "road");
  addVehicle(g, line.id);
  run(g, 700);
  const restored = decode(encode(g));
  assert.equal(restored.lines[0].loadingLimit, defaultLoadingLimit);
  run(g, 1500);
  run(restored, 1500);
  assert.deepEqual(restored, g);
});

test("the hint appears only for a freight route that leaves incomplete", () => {
  const g = brick();
  const line = buy(g, 1, 2, "road");
  const fleet = [line];
  // New route: it already waits, so there is nothing to suggest.
  run(g, 400);
  assert.equal(loadWaitHint(fleet, true), null);
  setLoadingLimit(g, line.id, 0);
  assert.equal(loadWaitHint(fleet), null, "nothing has left incomplete yet");
  let spent = 0;
  // The quarry has little to give: whatever leaves is a partial load.
  while (!leavesPartial(line) && spent++ < 3000) {
    g.sites[1].stock = Math.min(g.sites[1].stock, 3);
    step(g);
  }
  assert.ok(leavesPartial(line), "the vehicle left with less than a full load");
  const hint = loadWaitHint(fleet);
  assert.deepEqual(hint.ids, [line.id]);
  assert.match(hint.text, /неполным/);
  // Remembered by the panel while the vehicle drives back.
  assert.ok(loadWaitHint(fleet, true));
  // The button changes the setting and the hint goes away.
  enableLoadWait(g, hint.ids);
  assert.equal(line.loadingLimit, defaultLoadingLimit);
  assert.equal(loadWaitHint(fleet, true), null);
  assert.equal(loadWaitHint(fleet), null);
  validate(g);
});

test("the hint covers the vehicles that do not wait and ignores passengers and sold ones", () => {
  const g = brick();
  const first = buy(g, 1, 2, "road");
  const second = addVehicle(g, first.id);
  setLoadingLimit(g, second.id, 0);
  assert.deepEqual(loadWaitHint([first, second], true).ids, [second.id]);
  second.selling = true;
  assert.equal(loadWaitHint([first, second], true), null);
  build(g, 0, 3, "rail");
  const people = buy(g, 0, 3, "rail");
  assert.equal(loadWaitHint([people], true), null);
  run(g, 300);
  assert.equal(leavesPartial(people), false);
});

test("the button in the hint is the same as choosing the wait by hand", () => {
  const g = brick();
  const first = buy(g, 1, 2, "road");
  const second = addVehicle(g, first.id);
  for (const line of [first, second]) setLoadingLimit(g, line.id, 0);
  run(g, 500);
  const hand = decode(encode(g));
  const hint = loadWaitHint([first, second], true);
  assert.deepEqual(hint.ids, [first.id, second.id]);
  enableLoadWait(g, hint.ids);
  for (const line of hand.lines)
    setLoadingLimit(hand, line.id, defaultLoadingLimit);
  assert.deepEqual(hand, g);
  run(g, 1000);
  run(hand, 1000);
  assert.deepEqual(hand, g);
});

test("the default wait raises the income of a new route in the study", () => {
  // The study: brick to Zarechye, one truck per leg, 120 days.
  const without = measure(chains[0], 120, 0);
  const normal = measure(chains[0], 120, null);
  assert.ok(
    normal.perDay > without.perDay,
    `${normal.perDay} vs ${without.perDay}`,
  );
  // A route sold and bought again does not keep the old vehicle's setting.
  const g = brick();
  const gone = buy(g, 1, 2, "road");
  setLoadingLimit(g, gone.id, 0);
  sell(g, gone.id);
  run(g, 500);
  assert.equal(
    g.lines.some((line) => line.id === gone.id),
    false,
  );
  assert.equal(buy(g, 1, 2, "road").loadingLimit, defaultLoadingLimit);
});
