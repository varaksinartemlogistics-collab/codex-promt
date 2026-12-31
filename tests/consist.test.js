import test from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import {
  build,
  buy,
  extendPlatforms,
  legCost,
  newGame,
  orderWagons,
  price,
  sell,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";
import { extensionCost, wagonCost, wagons } from "../src/consist.js";
import { trainLength } from "../src/crossings.js";
import { addJunction } from "../src/junctions.js";
import { createTraffic } from "../src/traffic.js";
import { timetable } from "../src/schedule.js";
import { decode, encode } from "../src/storage.js";

function railway(longEnds = true) {
  const g = newGame(1950);
  build(g, 0, 3, "rail");
  const line = buy(g, 0, 3, "rail");
  if (longEnds) for (const site of [0, 3]) extendPlatforms(g, site);
  return { g, line };
}
const run = (g, ticks, each) => {
  for (let i = 0; i < ticks; i++) {
    step(g);
    each?.();
  }
};
// Runs until the train is away from both terminals.
function leave(g, line) {
  while (line.wait) step(g);
}

test("platforms are lengthened once, at a station with a railway", () => {
  const { g } = railway(false);
  const balance = g.balance;
  assert.throws(() => extendPlatforms(g, 4), /железную дорогу/);
  extendPlatforms(g, 0);
  assert.equal(g.balance, balance - extensionCost);
  const saved = encode(g);
  assert.throws(() => extendPlatforms(g, 0), /уже длинные/);
  const node = addJunction(g, "rail", { x: 7, z: -3 });
  assert.throws(() => extendPlatforms(g, node), /не найдена/);
  assert.equal(decode(saved).sites[0].longPlatforms, true);
});

test("a longer train needs long platforms at both terminals", () => {
  const { g, line } = railway(false);
  extendPlatforms(g, 0);
  const saved = encode(g);
  assert.throws(() => orderWagons(g, line.id, 4), /длинные платформы/);
  assert.throws(() => orderWagons(g, line.id, 3), /уже заказан/);
  assert.throws(() => orderWagons(g, line.id, 6), /Недопустимое/);
  assert.equal(encode(g), saved);
});

test("at a terminal wagons change at once: more load, dearer trips", () => {
  const { g, line } = railway();
  const balance = g.balance;
  const base = legCost(line);
  orderWagons(g, line.id, 5);
  assert.equal(g.balance, balance - 2 * wagonCost);
  assert.equal(wagons(line), 5);
  assert.equal(line.capacity, 60);
  assert.equal(line.wagonsNext, undefined);
  assert.ok(Math.abs(legCost(line) - base * 1.4) <= 1);
  g.sites[0].waiting[3] = 60;
  g.sites[0].stock += 60 - 12;
  leave(g, line);
  assert.ok(line.load > 36, "carries more than three coaches hold");
  validate(g);
});

test("on the line an order waits for the next terminal", () => {
  const { g, line } = railway();
  leave(g, line);
  const load = line.load;
  orderWagons(g, line.id, 4);
  assert.equal(wagons(line), 3);
  assert.equal(line.capacity, 36);
  assert.equal(line.load, load);
  const copy = decode(encode(g));
  run(g, 400, () => validate(g));
  run(copy, 400);
  assert.equal(wagons(line), 4);
  assert.equal(line.capacity, 48);
  assert.equal(encode(copy), encode(g));
});

test("dropped wagons are paid back at the same rate as a sold train", () => {
  const { g, line } = railway();
  orderWagons(g, line.id, 5);
  let balance = g.balance;
  orderWagons(g, line.id, 4);
  assert.equal(g.balance, balance + 0.6 * wagonCost);
  balance = g.balance;
  sell(g, line.id);
  assert.equal(g.balance, balance + 0.6 * (price("rail", true) + wagonCost));
  validate(g);
});

test("an unused order can be taken back", () => {
  const { g, line } = railway();
  leave(g, line);
  orderWagons(g, line.id, 5);
  orderWagons(g, line.id, 3);
  assert.equal(line.wagonsNext, undefined);
  assert.equal(wagons(line), 3);
  validate(g);
});

test("the timetable counts the wagons of the whole route", () => {
  const { g, line } = railway();
  buy(g, 0, 3, "rail");
  const before = timetable(g)[0].capacity;
  orderWagons(g, line.id, 5);
  const after = timetable(g)[0].capacity;
  assert.ok(Math.abs(after / before - 4 / 3) < 0.02);
});

test("a long train is drawn longer and takes longer to clear a track", () => {
  const { g, line } = railway();
  const scene = new Scene();
  const draw = createTraffic(scene, g);
  const drawn = () => scene.children.reduce((sum, mesh) => sum + mesh.count, 0);
  draw();
  assert.equal(drawn(), 4);
  const length = trainLength(line);
  orderWagons(g, line.id, 5);
  draw();
  assert.equal(drawn(), 6);
  assert.ok(Math.abs(trainLength(line) / length - 1.5) < 1e-9);
});

test("long trains pass each other at a siding and never stall", () => {
  const g = newGame(1950);
  g.balance = 100_000_000;
  g.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  const node = addJunction(g, "rail", { x: 6, z: -8 });
  build(g, 0, node, "rail", 0);
  build(g, node, 6, "rail", 0);
  upgradeSiding(g, node);
  for (const site of [0, 6]) extendPlatforms(g, site);
  const trains = [0, 1, 2].map(() => buy(g, 0, 6, "rail"));
  for (const train of trains) orderWagons(g, train.id, 5);
  run(g, 3000, () => validate(g));
  for (const train of trains) assert.ok(train.trips >= 10, String(train.trips));
});

test("saves with impossible trains are rejected", () => {
  const { g, line } = railway();
  const bus = buy(g, 0, 6, "road");
  orderWagons(g, line.id, 4);
  const good = encode(g);
  const broken = (change) => {
    const copy = decode(good);
    change(copy, copy.lines[0], copy.lines[1]);
    assert.throws(() => validate(copy), undefined, String(change));
  };
  broken((c, train) => (train.capacity = 36));
  broken((c, train) => (train.wagons = 6));
  broken((c, train) => (train.wagons = 3));
  broken((c, train) => (train.wagonsNext = 5));
  broken((c) => delete c.sites[3].longPlatforms);
  broken((c) => (c.sites[0].longPlatforms = 1));
  broken((c, train, road) => (road.wagons = 4));
  assert.ok(bus);
});
